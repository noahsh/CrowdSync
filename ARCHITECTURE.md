# CrowdSync — Architecture

> **One QR code. Every phone. One stage.**
> CrowdSync turns a room full of phones into a synchronized multi-speaker array and a pixel-mapped light show. No installs, no accounts, no custom backend.

---

## 1. System Overview

```
                        ┌────────────────────────────────────────────┐
                        │              HOST CONSOLE                  │
                        │                                            │
                        │  Show Director  ──  Clock Master (t=0)     │
                        │  WebAudio synth ──  Spatial zone router    │
                        │  QR + roster    ──  Light cue composer     │
                        └───────────────▲───────────────┬────────────┘
                                        │               │
                     SYNC_PING/PONG     │               │  SHOW_STATE / LIGHT_CUE
                     NODE_STATUS        │               │  AUDIO_CHUNK
                                        │               ▼
        ┌───────────────────────┬───────┴───────────┬───────────────────────┐
        │      GUEST NODE 1     │   GUEST NODE 2    │      GUEST NODE N     │
        │  Seat #01 / LEFT      │  Seat #02 / RIGHT │  Seat #N / WAVE       │
        │  Clock sync client    │                   │                       │
        │  Local WebAudio synth │  (identical DSP)  │  (identical DSP)      │
        │  Full-screen light    │                   │                       │
        └───────────────────────┴───────────────────┴───────────────────────┘
```

- **Topology:** strict star. The host is the only clock authority and the only show director. Guests never talk to each other on the control plane.
- **Zero backend:** signaling is provided by public WebRTC infrastructure via Trystero (BitTorrent trackers). On the same browser/origin, a `BroadcastChannel` adapter runs in parallel. Both adapters are multiplexed under one logical message bus, so mixed local + remote swarms work.
- **Demo determinism:** `?transport=local` forces `BroadcastChannel` only. This is what Playwright uses. `?transport=hybrid` (default) runs both.
- **No audio streaming:** audio is *scheduled locally*, not streamed. Only a small MP3/WAV payload is transferred once when the host uploads a track. The 128 BPM synth is generated on-device by every node.

---

## 2. Runtime Modules

| File | Responsibility |
| --- | --- |
| `src/core/types.ts` | Shared protocol envelope, show state, node registry types, constants. |
| `src/core/transport.ts` | Hybrid bus: Trystero (WebRTC DataChannels) + `BroadcastChannel`. Dedupes logical peers by `nodeId`. |
| `src/core/clockSync.ts` | NTP/Cristian clock client + host responder. RTT/offset math, trimmed sliding window, accuracy estimate. |
| `src/core/audioEngine.ts` | WebAudio graph, 128 BPM synth, uploaded-track decode/playback, lookahead scheduler, zone routing, analyser. |
| `src/core/lightEngine.ts` | Full-screen light renderer: strobe, color wave, audio reactive, rainbow, blackout, torch fallback. WakeLock. |
| `src/core/showMath.ts` | Pure helpers: beat phase, color wave seat hue, zone defaults, formatting. Shared by host + guest. |
| `src/core/hostSession.ts` | Host state machine: roster, seats, zones, show revisions, transfer orchestration, sync stats. |
| `src/core/guestSession.ts` | Guest state machine: discovery, clock client, show application, status heartbeat, unlock. |
| `src/state/sessions.ts` | React bindings via `useSyncExternalStore`, plus `useNow` for visual cadence. |
| `src/components/Backdrop.tsx` | Fixed aurora/grid/grain atmosphere shared by landing, host and simulator. |
| `src/components/BeatDial.tsx` | Beat-phase dial and bar pips for the master clock. |
| `src/components/SpectrumVisualizer.tsx` | Canvas FFT renderer over the host's real AnalyserNode. |
| `src/components/SpatialField.tsx` | Interactive zone map with drag/drop and click-to-cycle routing. |
| `src/components/CueCountdown.tsx` | Clock-synced guest pre-roll ring and countdown. |
| `src/components/ModeGallery.tsx` | Landing-page light mode gallery. |
| `src/pages/Landing.tsx` | Host/Join entry, mode gallery, system spec, demo launcher. |
| `src/pages/HostConsole.tsx` | Obsidian-glass director console, spectrum, readiness checklist. |
| `src/pages/GuestNode.tsx` | Touch-first guest screen, pre-roll, fades HUD. |
| `src/pages/Simulator.tsx` | Split-screen 1 host + 3 guest iframes. |
| `tests/unit/clockSync.test.ts` | Outlier rejection + convergence under simulated jitter. |
| `tests/swarm.spec.ts` | 4-tab E2E: discovery, <15ms lock, SHOW_STATE, color wave, upload, zero console errors. |
| `tests/simulator.spec.ts` | Auto-armed 4-node simulator E2E: lock, seats, wave, zero console errors. |

---

## 3. Transport Protocol

Every logical message is wrapped in one envelope. The transport broadcasts; receivers filter. This keeps the adapter surface tiny and makes `BroadcastChannel` and WebRTC interchangeable.

### 3.1 Envelope

```ts
interface Envelope<T = unknown> {
  v: 1;
  id: string;                 // `${nodeId}:${seq}` — dedupe key
  roomId: string;             // 4-char uppercase code
  from: string;               // logical nodeId (in-memory UUID per tab)
  role: 'host' | 'guest';
  to?: string;                // optional logical-node target; omitted = broadcast
  kind: MessageKind;
  sentAtPerf: number;         // sender performance.now(), diagnostics only
  payload: T;
}
```

- **Dedupe:** receiver keeps an LRU set of the last 600 envelope ids. Both adapters can deliver the same logical message; only the first is dispatched.
- **Peer identity:** Trystero's raw peer ids are transport-scoped and unstable. CrowdSync uses an in-memory `nodeId` (`crypto.randomUUID()`), announced in `HELLO`. All presence is derived from logical messages, never from transport peer events alone.
- **Presence:** `HELLO` heartbeat every 2s. Host expires nodes after 9s of silence. Any envelope from a node also refreshes presence.
- **Rooms:** 4 uppercase chars `[A-Z0-9]`, normalized. Channel/room namespace is `crowdsync:v1:<roomId>`. Trystero `appId` is `crowdsync-stage-v1`.
- **Payload size:** JSON for control. Audio chunks are base64 strings (≈32 KB raw → 43 KB encoded) so the same payload survives both Trystero's JSON actions and structured-clone `BroadcastChannel`.

### 3.2 Message Kinds

```ts
type MessageKind =
  | 'HELLO'          // node announces itself; host discovery + guest heartbeat
  | 'WELCOME'        // host → guest: seat, zone, host id, current show, roster size
  | 'SYNC_PING'      // guest → host: { nonce, t0 }
  | 'SYNC_PONG'      // host → guest: { nonce, t0, t1, t2 }
  | 'SYNC_STATUS'    // guest → host: { accuracyMs, rttMs, audioUnlocked }
  | 'SHOW_STATE'     // host → all: full authoritative show snapshot (revisioned)
  | 'LIGHT_CUE'      // host → all: immediate mode/palette cue (also folded into SHOW_STATE)
  | 'ZONE_ASSIGN'    // host → all: seat + zone roster revision
  | 'AUDIO_META'     // host → all: { trackId, name, mime, size, chunks, durationMs? }
  | 'AUDIO_CHUNK'    // host → all: { trackId, index, total, data(b64) }
  | 'AUDIO_END'      // host → all: { trackId }
  | 'AUDIO_ACK'      // guest → host: { trackId, ok }
  | 'NODE_STATUS'    // guest → host: live light color, seat, zone, sync, unlock state
  | 'SHOW_ACK';      // guest → host: confirms play scheduled { startAtMs, localLeadMs }
```

### 3.3 Key Payloads

```ts
interface HelloPayload {
  nodeId: string;
  role: 'host' | 'guest';
  label: string;             // "NODE-4F2A", device hint
  requestedSeat?: number;    // from ?seat= for tests/simulator; host may honor if free
  zone?: Zone;
  audioUnlocked?: boolean;
  accuracyMs?: number;
}

interface SyncPingPayload { nonce: string; t0: number; }
interface SyncPongPayload { nonce: string; t0: number; t1: number; t2: number; }

interface ShowState {
  revision: number;
  playing: boolean;
  bpm: number;               // 90–160
  track: ShowTrack;
  startAtMs: number;         // synced host clock; beat 0 / sample 0. 0 when stopped.
  lightMode: LightMode;
  palette: string[];         // hex colors
  seatCount: number;         // active guest roster size (for spatial normalization)
  updatedAtMs: number;
  updatedBy: string;
}

interface ShowTrack {
  id: string;                // 'synth-neon' | upload id
  kind: 'synth' | 'upload';
  name: string;
  mime?: string;
  size?: number;
  durationMs?: number;
}

type Zone = 'ALL' | 'LEFT' | 'RIGHT' | 'SUB' | 'WAVE';

type LightMode =
  | 'idle'
  | 'beat-strobe'
  | 'color-wave'
  | 'audio-reactive'
  | 'rainbow-pulse'
  | 'blackout'
  | 'torch';
```

`SHOW_STATE` is a **full snapshot**, not a delta. Revisions are monotonic; guests discard out-of-order revisions. This makes joining mid-show and recovering from dropped packets trivial.

---

## 4. Clock Synchronization

Guest-initiated Cristian/NTP exchange over the logical bus:

```
GUEST (local perf clock)                          HOST (master perf clock)
   t0 ───────────── SYNC_PING {nonce,t0} ─────────────▶ t1
                                                        │  (process)
   t3 ◀────────── SYNC_PONG {nonce,t0,t1,t2} ─────────── t2
```

```
RTT    = (t3 - t0) - (t2 - t1)        // network + transport only
offset = ((t1 - t0) + (t2 - t3)) / 2  // host_clock - guest_clock
```

- `getSyncedTimeMs()` = `performance.now() + offset`.
- Host's synced time is just `performance.now()`.
- **Sampler:** sliding window of the last **12** samples. Sort by RTT; discard the worst 25% and the best 25% (top/bottom 3 of 12) to reject jitter spikes. Remaining 6 samples are averaged with inverse-RTT weights. First valid sample seeds the offset directly; subsequent windows get a light EMA (`α=0.35`) to avoid display jumps while converging fast.
- **Accuracy:** `max(0.3, weightedRtt / 2)` — half the trimmed round-trip is the worst-case one-way error bound. Exposed as `±X.Xms`.
- **Cadence:** initial burst of 6 pings at 150 ms after discovery, then **every 5 s** a burst of 3 pings at 250 ms. This replenishes the 12-sample window and defeats oscillator drift.
- **Time domains:** only monotonic `performance.now()` is used for sync. `Date.now()` is never trusted. Audio scheduling converts synced time → `AudioContext.currentTime` at call time.

Pure functions (`computeClockSample`, `ClockFilter`) are exported for tests.

---

## 5. Audio Engine

### 5.1 Graph

```
synth sources ─┐
uploaded track ─┼─▶ masterGain ─▶ AnalyserNode ─▶ zone Panner ─▶ (SUB lowpass / WAVE delay) ─▶ destination
test tones ────┘
```

### 5.2 Scheduling

- Every node runs the **same deterministic synth DSP** against the **same absolute synced start time**.
- Host presses Play → `startAtMs = host.syncedNow + 1500` (1.5 s future lookahead). Start time is broadcast in `SHOW_STATE`.
- Guest converts: `when = audioCtx.currentTime + (startAtMs - getSyncedTimeMs()) / 1000`.
- A 25 ms scheduler timer schedules all 16th-note events up to 250 ms ahead on the WebAudio timeline. WebAudio's own sample clock handles the rest, so UI jank cannot shift a beat.
- A guest joining mid-show computes the elapsed step index from `startAtMs` and schedules from there; the synth loop is phase-locked, not restarted.
- BPM change while playing rebases a new `startAtMs` (host snaps the grid at the next command) and all nodes reschedule.

### 5.3 Uploaded Tracks

1. Host drags MP3/WAV → `File.arrayBuffer()` (≤ 12 MB) → decode locally for validation/duration.
2. Host broadcasts `AUDIO_META`, then `AUDIO_CHUNK` messages (32 KB raw base64 each) with backpressure (one chunk every ~4 ms, yielding to the event loop).
3. Guests append chunks, update progress, and `decodeAudioData` after `AUDIO_END`. Each guest sends `AUDIO_ACK`.
4. Host console shows per-track transfer progress and ready-peer count. Play waits for the host's local decode; guests start at the shared offset if their buffer is ready, otherwise they join at the next show command.

### 5.4 Spatial Roles

| Zone | Routing |
| --- | --- |
| `ALL` | center pan, full band |
| `LEFT` | hard-left panner |
| `RIGHT` | hard-right panner |
| `SUB` | low-pass ≈ 140 Hz, mono-ish center, +2 dB |
| `WAVE` | center pan + `50 ms × seatIndex` delay ripple |

Zones affect audio routing only. Color wave always maps seats across all nodes.

### 5.5 Built-in Demo Track

`synth-neon` at 128 BPM, A minor, 2-bar loop:
- Kick on 1 & 3 (four-on-the-floor variant with offbeat ghost), pitch-swept sine.
- Sub bass on the "and" of each beat, saw → lowpass envelope.
- 16th-note triangle arpeggio `A3 C4 E4 G4` with alternating octaves.
- Filtered noise hats, accents on offbeats.
- Optional spatial sweep test tone (`startSweepTest`) for room calibration.

---

## 6. Light Engine

Guest renders a fixed full-screen DOM stage driven by `requestAnimationFrame`; all color/phase math is a pure function of `getSyncedTimeMs()`, `seatIndex`, `seatCount`, BPM, and start time. No pixel data is sent from the host — each phone computes the same show locally.

| Mode | Behavior |
| --- | --- |
| `beat-strobe` | Near-white flash on each downbeat; 90 ms decay; black between beats. |
| `color-wave` | Neon gradient; node hue = `(seatIndex / max(1, seatCount-1) + t*0.08) % 1`, so color physically travels across the room in seat order. |
| `audio-reactive` | Bass energy from the local `AnalyserNode` drives brightness + radial scale. |
| `rainbow-pulse` | Rotating hue, sine brightness breathing, palette tint overlay. |
| `blackout` | True black, HUD only. |
| `torch` | Best-effort rear camera torch via `applyConstraints({advanced:[{torch:true}]})` on Android Chrome; falls back to max-brightness screen strobe and reports `torch: 'fallback'`. |

- The stage exposes testable attributes: `data-light-mode`, `data-color`, `data-phase`, `data-seat-index`, `data-seat-count`, `data-flash`.
- A cue overlay counts down the 1500 ms future start from the synchronized clock; every node dismisses it on the same downbeat.
- HUD auto-fades after 5 s, tap to reveal. Touch targets ≥ 56 px.
- `navigator.wakeLock.request('screen')` on unlock; re-acquired on `visibilitychange`. All failures are non-fatal (iOS Safari may reject).

---

## 7. Host Console & Guest UX

- **Landing:** HOST A SHOW / JOIN (4-char code) / LAUNCH 4-NODE DEMO. Obsidian glass, neon cyan + magenta, monospace telemetry.
- **Host:** top telemetry bar (room, QR modal, node count, `±ms` swarm lock), transport deck (play/pause/stop, 90-160 BPM, synth/upload, transfer progress), a live FFT spectrum, light matrix with mode swatches, color palette mixer, spatial stage field with drag/drop zone routing, readiness checklist, and a live node grid with seat, zone cycling, RTT, and screen-color preview.
- **Guest:** one giant TAP TO SYNC & UNLOCK AUDIO (fulfills iOS/Android gesture policy), a synchronized pre-roll ring, then full-screen light + auto-fading corner HUD (`LOCKED ±3.8ms | SEAT #04 | ZONE: LEFT`).
- **Simulator:** `/demo` embeds a real host console + 3 real guest iframes over `BroadcastChannel`, auto-arms the swarm and cues the color wave. This is also a manual test harness for the exact production code.
- **Design system:** bundled Space Grotesk + JetBrains Mono, obsidian glass panels, animated aurora/grain atmosphere, pointer spotlight, reduced-motion support, and GitHub Pages-safe routing.

---

## 8. Reliability & Constraints

- **No clock trust across reloads:** node ids are per-page-load. Reconnecting yields a fresh seat.
- **Late join:** `WELCOME` + latest `SHOW_STATE` snapshot catches a guest up instantly. Lights use synced phase; audio starts at the correct offset or waits for the next cue.
- **Graceful degradation:** WebAudio unavailable → lights and telemetry still run. WakeLock denied → no-op. Torch unsupported → screen strobe. Trystero unavailable → local BC still works.
- **Security:** room codes are capability tokens (4 chars, ~1.7M combinations; ephemeral, no data persisted). No personal data collected. Audio upload is peer-to-peer and never leaves the swarm.
- **Strict TypeScript:** `tsc --noEmit` must pass with zero errors. Unit tests use Vitest; E2E uses Playwright Chromium with 4 real tabs.

---

## 9. Verification Plan

1. **Unit (7/7):** deterministic jitter simulation. 12 samples with 25% RTT outliers must be rejected; convergence error < 10 ms (target < 1 ms) under ±3 ms jitter. Replay/unsolicited pongs are ignored.
2. **E2E (`tests/swarm.spec.ts`):** one host + three guest tabs on the same browser context over `BroadcastChannel`.
   - All 3 guests appear in host roster, each locked below `< 15 ms`.
   - Zone reassignment propagates; every guest reports color-wave light state with the correct seat and distinct color.
   - Host Play → each guest receives `playing: true` and schedules within the 1500 ms lead window at the identical `startAtMs`.
   - A generated WAV is chunked, all 3 guests decode/ACK it, and the uploaded track is re-cued.
   - QR modal opens/closes; zero console errors / page errors across all four pages.
3. **Simulator (`tests/simulator.spec.ts`):** `/demo` auto-arms, all 3 iframes reach `<15 ms`, render distinct color-wave seats, and the host reports 3 playing nodes with zero errors.
4. **Cross-context probe:** host and guest in isolated browser contexts connect through Trystero in ~2 s with ±3.0 ms measured accuracy.
5. **Manual:** QR join on real phones, torch test on Android Chrome, wake lock/HUD behavior.

---

## 10. Deployment & GitHub Pages

- **Static only:** `npm run build` emits a Vite SPA. There is no server process.
- **Base path:** `vite.config.ts` derives `base` from `GITHUB_REPOSITORY` under `GITHUB_ACTIONS` (e.g. `/CrowdSync/`). `routerBasename()` and `appPath()/appUrl()` apply the same base to BrowserRouter, QR codes and simulator iframes.
- **SPA fallback:** the Pages workflow copies `dist/index.html` to `dist/404.html`, so `/join/CODE` and `/host/CODE` deep links boot the app.
- **Workflows:** `.github/workflows/ci.yml` runs typecheck, unit and both Playwright suites; `.github/workflows/deploy.yml` builds with the correct base and publishes to Pages.
- **Live URL:** <https://noahsh.github.io/CrowdSync/>.
- **Share card:** `public/og.png` (1200×630) and Open Graph/Twitter metadata ship with the app.
