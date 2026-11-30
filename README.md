<div align="center">
  <img src="public/favicon.svg" width="88" height="88" alt="CrowdSync icon" />
  <h1>CrowdSync</h1>
  <p><strong>One QR. Every phone. One stage.</strong></p>
  <p>A zero-install web app that turns a room of phones into a sample-locked speaker array<br/>and a seat-mapped pixel light show — without a show server.</p>

  <p>
    <a href="https://noahsh.github.io/CrowdSync/"><img alt="Live demo" src="https://img.shields.io/badge/live_demo-open_stage-00F0FF?style=for-the-badge&labelColor=07080D" /></a>
    <a href="https://github.com/noahsh/CrowdSync/blob/main/ARCHITECTURE.md"><img alt="Architecture" src="https://img.shields.io/badge/read-architecture-FF0055?style=for-the-badge&labelColor=07080D" /></a>
    <a href="https://github.com/noahsh/CrowdSync/blob/main/LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-B6FF3C?style=for-the-badge&labelColor=07080D" /></a>
  </p>

  <p>
    <a href="https://github.com/noahsh/CrowdSync/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/noahsh/CrowdSync/actions/workflows/ci.yml/badge.svg" /></a>
    <a href="https://github.com/noahsh/CrowdSync/actions/workflows/deploy.yml"><img alt="Deploy" src="https://github.com/noahsh/CrowdSync/actions/workflows/deploy.yml/badge.svg" /></a>
  </p>
</div>

<img src="docs/screenshots/landing.png" width="100%" alt="CrowdSync landing page — One room. Every phone. One stage." />

## Why CrowdSync

Most multi-device light shows need a server, a native app, or a stream of pixels over the network. CrowdSync pushes the entire show to each phone:

- **Clock-locked by design.** NTP-style ping/pong over WebRTC, a 12-sample jitter-trimmed window, and a 5-second re-lock. The target is **< 15 ms**; local tabs measure under **±1 ms**.
- **Audio is scheduled, not streamed.** Every node synthesizes the same 128 BPM track locally and starts it at the same absolute synced timestamp with a **1500 ms future lookahead**.
- **Lights are math, not video.** Color wave, beat strobe, bass-reactive pulse, rainbow, blackout, and best-effort torch are computed on-device from the shared clock and seat index.
- **Zero backend.** Trystero (public Nostr signaling + WebRTC) handles cross-device swarms. `BroadcastChannel` handles same-browser demos and the entire Playwright suite.
- **Zero install.** Scan a QR, tap once to unlock audio, and you are a node.

## Four-node simulator

<a href="https://noahsh.github.io/CrowdSync/demo"><img src="docs/screenshots/simulator.png" width="100%" alt="Live 4-node simulator with one host console and three synchronized guest nodes" /></a>

<p align="center"><sub>The deployed demo runs a real host console plus three real guest iframes over BroadcastChannel. It auto-arms, locks, and cues the color wave.</sub></p>

## Screens

| Guest — tap to sync | Guest — synchronized pre-roll | Guest — color wave |
|:---:|:---:|:---:|
| <img src="docs/screenshots/guest-unlock.png" alt="Guest unlock screen" /> | <img src="docs/screenshots/countdown.png" alt="Synchronized cue countdown" /> | <img src="docs/screenshots/guest.png" alt="Guest full-screen light show" /> |

<details>
<summary><strong>Open the full host console screenshot</strong></summary>
<br/>
<img src="docs/screenshots/host.png" width="100%" alt="CrowdSync host console with transport deck, live spectrum, light matrix, spatial field, node grid, readiness checklist and logs" />
</details>

## What the host gets

- **Live stage console** with obsidian glass, mono telemetry, and a real-time master spectrum.
- **Transport deck:** play/re-cue, pause, stop, 90–160 BPM dial, synth presets, and drag-and-drop MP3/WAV upload.
- **Chunked track transfer** over the data channel, with per-node decode acknowledgements and transfer progress.
- **Light matrix:** Beat Strobe, Color Wave, Audio Reactive, Rainbow Pulse, Torch/Flash, Blackout, plus a custom 4-stop palette mixer.
- **Spatial stage field:** drag nodes between `ALL`, `LEFT`, `RIGHT`, `SUB`, `WAVE` lanes or click to cycle zones.
- **Live node grid:** seat, zone, RTT, lock accuracy, audio state, and the node's actual screen color.
- **Show readiness:** a go/no-go checklist for clock, swarm lock, source, and host audio.

## Under the hood

```text
        SYNC_PING (t0)
GUEST ─────────────────────────────────────▶ HOST
  t3 ◀─────────────────────────────────────  t1, t2
        SYNC_PONG (t0, t1, t2)

RTT    = (t3 - t0) - (t2 - t1)
OFFSET = ((t1 - t0) + (t2 - t3)) / 2

12 samples → sort by RTT → discard top/bottom 25% → inverse-RTT weighted mean
```

- **Host is the clock master.** `getSyncedTimeMs()` is `performance.now() + offset` on each guest.
- **Audio lookahead:** the host sets `startAtMs = syncedNow + 1500`, broadcasts a full `SHOW_STATE`, and each node maps that absolute time onto its own `AudioContext.currentTime`.
- **Uploads:** the host decodes the file once, base64-chunks 32 KB slices over the transport, and guests reassemble and decode locally before playback.
- **Topology:** strict star. Guests only talk to the host. Presence is logical (`HELLO` heartbeats), not tied to transport peer ids.
- **Deduping:** Trystero and BroadcastChannel can deliver the same envelope; receivers keep an LRU of envelope ids and drop duplicates.

Read the full protocol, node state machines, and test plan in [`ARCHITECTURE.md`](./ARCHITECTURE.md).

## Quick start

Requires Node 18+ (tested on Node 22).

```bash
git clone https://github.com/noahsh/CrowdSync.git
cd CrowdSync
npm install
npm run dev
```

Open **http://127.0.0.1:5180**.

- **Instant demo:** open `/demo` (or click **Live demo** on the landing page) for 1 host + 3 guests, auto-armed.
- **Real phones:** host a show, open the QR, scan on each phone, tap **TAP TO SYNC & UNLOCK AUDIO**, then play.
- For same-Wi-Fi testing: `npm run dev -- --host 0.0.0.0`, then open the printed Network URL on the host. Use HTTPS for wake lock, torch, and the smoothest P2P behavior.

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Vite dev server on `127.0.0.1:5180`. |
| `npm run typecheck` | Strict `tsc --noEmit`. Zero errors. |
| `npm test` | Vitest: clock outlier rejection + jitter convergence. |
| `npm run test:e2e` | Playwright: 4-tab swarm + auto-running simulator. |
| `npm run build` | Typecheck + production static bundle. |
| `npm run preview` | Preview the production build on port `4188`. |

The Playwright suite starts its own dev server on port 5180. Install browsers once with `npx playwright install chromium`.

## Verified behavior

The test suite is not decorative:

- **7/7 unit tests** pass, including a real ping/pong estimator under deterministic ±3 ms jitter and injected RTT outliers.
- **2/2 Playwright suites** pass in Chromium:
  - one host + three guest tabs discover each other, reach a **< 15 ms lock**, receive the same `SHOW_STATE`, arm audio at the identical `startAtMs`, and render distinct synchronized color-wave pixels;
  - zone reassignment, a generated WAV transfer to 3/3 nodes, QR modal, and the 4-node auto-simulator are exercised;
  - **zero console errors** are allowed across the swarm.
- A separate cross-context WebRTC probe connected host and guest through Trystero in **~2 s** with **±3.0 ms** clock accuracy.
- `tsc --noEmit` and `npm run build` are clean.

## Deploy

The repo ships with a GitHub Pages workflow. Push to `main`; the action builds with the correct `/CrowdSync/` base, writes an SPA `404.html` fallback, uploads the artifact, and publishes:

**https://noahsh.github.io/CrowdSync/**

No backend, no environment variables, no accounts.

## Project map

```text
src/core/
  clockSync.ts      NTP math, trimmed window, re-lock cadence
  transport.ts      BroadcastChannel + Trystero bus, dedupe
  audioEngine.ts    synth, lookahead scheduler, uploads, spatial routing
  lightEngine.ts    60fps light stage, torch, wake lock
  hostSession.ts    roster, seats, show revisions, chunk transfer
  guestSession.ts   discovery, lock, cue application, ACK/report loop
  showMath.ts       beat grid, palette interpolation, light frames
src/pages/
  Landing.tsx       hero, mode gallery, system spec
  HostConsole.tsx   director console
  GuestNode.tsx     tap-to-sync + full-screen node
  Simulator.tsx     real host + 3 real guest iframes
tests/
  unit/clockSync.test.ts
  swarm.spec.ts
  simulator.spec.ts
```

## Transport modes

Append `?transport=` to a host or guest URL:

| Mode | Behavior |
| --- | --- |
| `hybrid` (default) | Trystero WebRTC + same-origin BroadcastChannel, deduped by envelope id. |
| `local` | BroadcastChannel only. Used by the simulator and Playwright. |
| `p2p` | Trystero only. Useful across devices. |

## Compatibility & caveats

- **Audio** requires a tap on the guest (iOS/Android autoplay policy). The host play button is also a gesture.
- **Screen Wake Lock** works on Chromium/Android; iOS may decline. Failure is non-fatal.
- **Torch** is Android-Chrome best-effort. Other devices get a max-brightness screen-strobe fallback.
- **Public signaling:** Trystero uses public Nostr relays + STUN. A dead relay can log an external WebSocket error in DevTools; the local bus and remaining relays keep working.
- **Browser support:** modern Chromium and Safari. For real-device shows, serve over HTTPS (GitHub Pages does).
- **Room codes are capabilities.** 4 characters, ephemeral, no persistence. Share only with the room.

## License

MIT © 2026 noahsh. See [`LICENSE`](./LICENSE).

<p align="center"><sub>Built with React, Vite, TypeScript, Tailwind, Trystero, WebAudio and a slightly unreasonable obsession with clocks.</sub></p>
