import { AudioEngine } from './audioEngine'
import { base64ToBytes } from './base64'
import { ClockSyncClient } from './clockSync'
import { LightEngine } from './lightEngine'
import { createInitialShow, createNodeId, defaultZoneForSeat } from './showMath'
import { HybridTransport } from './transport'
import {
  BPM_MAX,
  BPM_MIN,
  DEFAULT_PALETTE,
  HEARTBEAT_MS,
  LIGHT_MODES,
  SYNC_TARGET_MS,
  ZONES,
  type AudioAckPayload,
  type AudioChunkPayload,
  type AudioMetaPayload,
  type Envelope,
  type GuestSnapshot,
  type HelloPayload,
  type LightCuePayload,
  type LightMode,
  type LogEntry,
  type ShowAckPayload,
  type ShowState,
  type SyncPongPayload,
  type TransportMode,
  type WelcomePayload,
  type Zone,
  type ZoneAssignPayload,
} from './types'

const HEX_RE = /^#[0-9a-fA-F]{6}$/
const LIGHT_MODE_IDS = new Set<string>([...LIGHT_MODES.map((mode) => mode.id), 'idle'])
const HOST_TIMEOUT_MS = 12_000

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function parseZone(value: unknown): Zone | null {
  return ZONES.includes(value as Zone) ? (value as Zone) : null
}

function parseShow(value: unknown): ShowState | null {
  if (!value || typeof value !== 'object') return null
  const v = value as Record<string, unknown>
  const trackRaw = v.track as Record<string, unknown> | undefined
  if (!trackRaw || typeof trackRaw.id !== 'string' || typeof trackRaw.name !== 'string') return null
  if (typeof v.revision !== 'number' || typeof v.playing !== 'boolean') return null
  if (typeof v.bpm !== 'number' || typeof v.startAtMs !== 'number') return null
  if (typeof v.seatCount !== 'number') return null

  const palette = Array.isArray(v.palette)
    ? v.palette.filter((color): color is string => typeof color === 'string' && HEX_RE.test(color))
    : []
  const lightMode = LIGHT_MODE_IDS.has(String(v.lightMode))
    ? (v.lightMode as LightMode)
    : 'idle'

  return {
    revision: Math.max(0, Math.floor(v.revision)),
    playing: v.playing,
    bpm: Math.min(BPM_MAX, Math.max(BPM_MIN, Math.round(v.bpm))),
    startAtMs: Number.isFinite(v.startAtMs) ? v.startAtMs : 0,
    track: {
      id: trackRaw.id,
      kind: trackRaw.kind === 'upload' ? 'upload' : 'synth',
      name: trackRaw.name,
      mime: typeof trackRaw.mime === 'string' ? trackRaw.mime : undefined,
      size: typeof trackRaw.size === 'number' ? trackRaw.size : undefined,
      durationMs: typeof trackRaw.durationMs === 'number' ? trackRaw.durationMs : undefined,
      preset: typeof trackRaw.preset === 'string' ? trackRaw.preset : undefined,
    },
    lightMode,
    palette: palette.length > 0 ? palette.slice(0, 6) : [...DEFAULT_PALETTE],
    seatCount: Math.max(0, Math.floor(v.seatCount)),
    updatedAtMs: typeof v.updatedAtMs === 'number' ? v.updatedAtMs : Date.now(),
    updatedBy: typeof v.updatedBy === 'string' ? v.updatedBy : 'host',
  }
}

function parseWelcome(value: unknown): WelcomePayload | null {
  if (!value || typeof value !== 'object') return null
  const v = value as Record<string, unknown>
  const show = parseShow(v.show)
  const zone = parseZone(v.zone)
  if (!show || !zone) return null
  if (typeof v.hostId !== 'string' || typeof v.seatIndex !== 'number') return null
  return {
    hostId: v.hostId,
    hostLabel: typeof v.hostLabel === 'string' ? v.hostLabel : v.hostId,
    seatIndex: Math.max(1, Math.floor(v.seatIndex)),
    zone,
    seatCount: typeof v.seatCount === 'number' ? Math.max(0, Math.floor(v.seatCount)) : show.seatCount,
    show,
    hostNowMs: typeof v.hostNowMs === 'number' ? v.hostNowMs : 0,
  }
}

function parsePong(value: unknown): SyncPongPayload | null {
  if (!value || typeof value !== 'object') return null
  const v = value as Record<string, unknown>
  if (
    typeof v.nonce !== 'string' ||
    typeof v.t0 !== 'number' ||
    typeof v.t1 !== 'number' ||
    typeof v.t2 !== 'number'
  ) {
    return null
  }
  return { nonce: v.nonce, t0: v.t0, t1: v.t1, t2: v.t2 }
}

function parseAudioMeta(value: unknown): AudioMetaPayload | null {
  if (!value || typeof value !== 'object') return null
  const v = value as Record<string, unknown>
  if (typeof v.trackId !== 'string' || typeof v.name !== 'string') return null
  if (typeof v.size !== 'number' || typeof v.chunks !== 'number' || v.chunks < 1) return null
  return {
    trackId: v.trackId,
    name: v.name,
    mime: typeof v.mime === 'string' ? v.mime : 'audio/mpeg',
    size: Math.max(0, Math.floor(v.size)),
    chunks: Math.floor(v.chunks),
    durationMs: typeof v.durationMs === 'number' ? v.durationMs : undefined,
  }
}

function parseAudioChunk(value: unknown): AudioChunkPayload | null {
  if (!value || typeof value !== 'object') return null
  const v = value as Record<string, unknown>
  if (typeof v.trackId !== 'string' || typeof v.data !== 'string') return null
  if (typeof v.index !== 'number' || typeof v.total !== 'number') return null
  return {
    trackId: v.trackId,
    index: Math.max(0, Math.floor(v.index)),
    total: Math.max(1, Math.floor(v.total)),
    data: v.data,
  }
}

interface IncomingTrack {
  trackId: string
  meta: AudioMetaPayload
  chunks: Array<Uint8Array | null>
  received: number
}

export interface GuestSessionOptions {
  transport?: TransportMode
  requestedSeat?: number
  requestedZone?: Zone
  /** Simulator-only: proceed with the visual show if autoplay policy blocks audio. */
  allowVisualOnlyUnlock?: boolean
}

export class GuestSession {
  readonly roomId: string
  readonly nodeId: string
  readonly label: string

  private readonly transportMode: TransportMode
  private readonly transport: HybridTransport
  private readonly audio: AudioEngine
  private readonly light: LightEngine
  private readonly listeners = new Set<() => void>()
  private readonly requestedSeat: number | undefined
  private readonly requestedZone: Zone | undefined
  private readonly allowVisualOnlyUnlock: boolean

  private hostId: string | null = null
  private hostLabel = ''
  private hostPresent = false
  private lastHostSeenAt = 0
  private clock: ClockSyncClient | null = null
  private hadClockLock = false
  private syncSnapshot = { offsetMs: 0, accuracyMs: 999, rttMs: 0, samples: 0 }

  private show: ShowState
  private seatIndex: number
  private zone: Zone
  private totalNodes = 1
  private unlocked = false
  private wakeLock = false
  private lastAckedStartAt = 0

  private incoming: IncomingTrack | null = null
  private incomingPercent: number | null = null
  private pendingAudio: { trackId: string; data: ArrayBuffer; meta: AudioMetaPayload } | null = null
  private lastWelcomeSeat = -1
  private lastWelcomeZone: Zone | null = null

  private logs: LogEntry[] = []
  private logId = 0
  private snapshot: GuestSnapshot
  private transportDetail = { local: false, p2p: false }
  private errorValue: string | undefined
  private started = false
  private publishQueued = false
  private heartbeatTimer: number | null = null
  private statusTimer: number | null = null
  private watchTimer: number | null = null

  constructor(roomId: string, options: GuestSessionOptions = {}) {
    this.roomId = roomId.toUpperCase()
    this.nodeId = createNodeId()
    this.label = `NODE-${this.nodeId.slice(-4).toUpperCase()}`
    this.transportMode = options.transport ?? 'hybrid'
    this.requestedSeat =
      typeof options.requestedSeat === 'number' &&
      Number.isFinite(options.requestedSeat) &&
      options.requestedSeat >= 1
        ? Math.min(99, Math.floor(options.requestedSeat))
        : undefined
    this.requestedZone = options.requestedZone
    this.allowVisualOnlyUnlock = options.allowVisualOnlyUnlock === true
    this.seatIndex = this.requestedSeat ?? 0
    this.zone = options.requestedZone ?? defaultZoneForSeat(this.requestedSeat ?? 1)
    this.show = createInitialShow('host')

    this.audio = new AudioEngine({
      getSyncedTimeMs: () => this.getSyncedTimeMs(),
      onStatus: () => this.schedulePublish(),
      onSchedule: (info) => {
        this.addLog('info', `Audio armed · lead +${Math.round(info.localLeadMs)}ms`)
        this.sendShowAck(info)
        this.schedulePublish()
      },
    })

    this.light = new LightEngine({
      getSyncedTimeMs: () => this.getSyncedTimeMs(),
      getShow: () => this.show,
      getPlacement: () => ({
        seatIndex: this.seatIndex > 0 ? this.seatIndex : 1,
        seatCount: Math.max(1, this.totalNodes),
        zone: this.zone,
      }),
      getBass: () => this.audio.getBassEnergy(),
      onTorchChange: (torch) => {
        if (torch === 'fallback') this.addLog('warn', 'Hardware torch unavailable — screen strobe engaged')
        this.schedulePublish()
      },
    })

    this.transport = new HybridTransport({
      roomId: this.roomId,
      nodeId: this.nodeId,
      role: 'guest',
      mode: this.transportMode,
      onMessage: (envelope) => this.handleMessage(envelope),
      onPeerHint: () => this.sendHello(),
      onLog: (level, text) => this.addLog(level, text),
      onDetailChange: (detail) => {
        this.transportDetail = detail
        this.schedulePublish()
      },
    })

    this.snapshot = this.buildSnapshot()
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  getSnapshot = (): GuestSnapshot => this.snapshot

  getAudioEngine(): AudioEngine {
    return this.audio
  }

  getLightEngine(): LightEngine {
    return this.light
  }

  mountLight(target: HTMLElement): void {
    this.light.mount(target)
  }

  unmountLight(): void {
    this.light.unmount()
  }

  note(level: LogEntry['level'], text: string): void {
    this.addLog(level, text)
  }

  async start(): Promise<void> {
    if (this.started) return
    this.started = true
    this.addLog('info', `Node booting · room ${this.roomId} · ${this.transportMode}`)
    try {
      await this.transport.start()
      if (!this.started) return
      this.transportDetail = this.transport.detail
      this.attachDebug()
      this.sendHello()
      void this.light
        .enableWakeLock()
        .then((active) => {
          this.wakeLock = active
          this.schedulePublish()
        })
        .catch(() => undefined)
      this.heartbeatTimer = window.setInterval(() => {
        this.sendHello()
        this.checkHostHealth()
      }, HEARTBEAT_MS)
      this.statusTimer = window.setInterval(() => {
        this.sendStatus()
        this.sendSyncStatus()
      }, 1_000)
      this.watchTimer = window.setInterval(() => this.checkHostHealth(), 1_000)
      this.addLog('info', 'Listening for host beacon…')
    } catch (event) {
      this.errorValue = errorText(event)
      this.addLog('error', `Node failed to start: ${this.errorValue}`)
    }
    this.schedulePublish()
  }

  stop(): void {
    if (!this.started) return
    this.started = false
    if (this.heartbeatTimer !== null) window.clearInterval(this.heartbeatTimer)
    if (this.statusTimer !== null) window.clearInterval(this.statusTimer)
    if (this.watchTimer !== null) window.clearInterval(this.watchTimer)
    this.heartbeatTimer = null
    this.statusTimer = null
    this.watchTimer = null
    this.clock?.stop()
    this.clock = null
    this.audio.dispose()
    this.light.dispose()
    this.transport.stop()
    this.detachDebug()
    this.listeners.clear()
  }

  /** Must be called directly from a user gesture (iOS/Android audio unlock). */
  async unlock(): Promise<boolean> {
    if (this.unlocked) return true
    try {
      const audioOk = await this.audio.unlock()
      if (!audioOk && !this.allowVisualOnlyUnlock) {
        this.addLog('error', 'AudioContext could not be unlocked — tap again')
        this.schedulePublish()
        return false
      }
      this.unlocked = true
      this.wakeLock = await this.light.enableWakeLock().catch(() => false)
      if (audioOk) {
        this.audio.setSpatial(this.zone, this.seatIndex > 0 ? this.seatIndex : 1)
        if (this.clock?.hasLock) this.audio.handleShow(this.show)
      }

      if (this.pendingAudio && audioOk) {
        const pending = this.pendingAudio
        this.pendingAudio = null
        void this.finishTrackDecode(pending.trackId, pending.data, pending.meta)
      }

      this.addLog(
        audioOk ? 'info' : 'warn',
        audioOk
          ? `Audio unlocked · wake lock ${this.wakeLock ? 'held' : 'unavailable'}`
          : 'Visual-only unlock — autoplay policy blocked audio',
      )
      this.sendHello()
      this.sendStatus()
      this.sendSyncStatus()
      this.schedulePublish()
      return audioOk
    } catch (event) {
      this.addLog('error', `Unlock failed: ${errorText(event)}`)
      this.schedulePublish()
      return false
    }
  }

  /* ─────────────────────────── Transport handlers ─────────────────────────── */

  private handleMessage(envelope: Envelope): void {
    if (!this.started) return
    if (envelope.to && envelope.to !== this.nodeId) return
    if (envelope.role !== 'host') return
    if (!this.noteHost(envelope.from)) return

    switch (envelope.kind) {
      case 'HELLO':
        break
      case 'WELCOME':
        this.handleWelcome(envelope.from, envelope.payload)
        break
      case 'SHOW_STATE':
        this.applyShow(envelope.payload)
        break
      case 'LIGHT_CUE':
        this.handleLightCue(envelope.payload)
        break
      case 'ZONE_ASSIGN':
        this.handleZoneAssign(envelope.payload)
        break
      case 'SYNC_PONG':
        this.handlePong(envelope.payload)
        break
      case 'AUDIO_META':
        this.handleAudioMeta(envelope.payload)
        break
      case 'AUDIO_CHUNK':
        this.handleAudioChunk(envelope.payload)
        break
      case 'AUDIO_END':
        this.handleAudioEnd(envelope.payload)
        break
      default:
        break
    }
  }

  private noteHost(hostId: string): boolean {
    const now = Date.now()
    if (!this.hostId) {
      this.setHost(hostId)
      this.lastHostSeenAt = now
      return true
    }
    if (this.hostId === hostId) {
      this.lastHostSeenAt = now
      if (!this.hostPresent) {
        this.hostPresent = true
        this.addLog('info', `Host ${this.hostId.slice(-4).toUpperCase()} reacquired`)
        this.schedulePublish()
      }
      return true
    }
    if (!this.hostPresent || now - this.lastHostSeenAt > 8_000) {
      this.setHost(hostId)
      this.lastHostSeenAt = now
      return true
    }
    return false
  }

  private setHost(hostId: string): void {
    this.clock?.stop()
    this.hadClockLock = false
    this.hostId = hostId
    this.hostLabel = `HOST-${hostId.slice(-4).toUpperCase()}`
    this.hostPresent = true
    this.seatIndex = this.requestedSeat ?? 0
    this.zone = this.requestedZone ?? defaultZoneForSeat(this.requestedSeat ?? 1)
    this.syncSnapshot = { offsetMs: 0, accuracyMs: 999, rttMs: 0, samples: 0 }
    this.lastAckedStartAt = 0
    this.addLog('info', `Host found · ${this.hostLabel} · starting clock sync`)

    this.clock = new ClockSyncClient({
      sendPing: (payload) => {
        if (this.hostId) this.transport.send('SYNC_PING', payload, this.hostId)
      },
      onUpdate: (snapshot) => {
        this.syncSnapshot = {
          offsetMs: snapshot.offsetMs,
          accuracyMs: snapshot.accuracyMs,
          rttMs: snapshot.rttMs,
          samples: snapshot.samples,
        }
        if (!this.hadClockLock && snapshot.samples > 0) {
          this.hadClockLock = true
          this.addLog('cue', `CLOCK LOCKED · ±${snapshot.accuracyMs.toFixed(1)}ms · ${snapshot.samples} samples`)
          if (this.unlocked) this.audio.handleShow(this.show)
        }
        this.sendSyncStatus()
        this.schedulePublish()
      },
    })
    this.clock.start()
    this.sendHello()
    this.schedulePublish()
  }

  private handleWelcome(hostId: string, value: unknown): void {
    const welcome = parseWelcome(value)
    if (!welcome || welcome.hostId !== hostId) return
    this.hostLabel = welcome.hostLabel
    this.hostPresent = true
    this.lastHostSeenAt = Date.now()
    const previousSeat = this.seatIndex
    const previousZone = this.zone
    this.seatIndex = welcome.seatIndex
    this.zone = welcome.zone
    this.totalNodes = Math.max(welcome.seatCount, 1)
    this.applyShow(welcome.show)
    if (this.unlocked && (previousSeat !== this.seatIndex || previousZone !== this.zone)) {
      this.audio.setSpatial(this.zone, this.seatIndex)
    }

    if (this.seatIndex !== this.lastWelcomeSeat || this.zone !== this.lastWelcomeZone) {
      this.lastWelcomeSeat = this.seatIndex
      this.lastWelcomeZone = this.zone
      this.addLog(
        'info',
        `Linked · seat #${String(this.seatIndex).padStart(2, '0')} · zone ${this.zone} · ${this.totalNodes} nodes`,
      )
    }
    this.sendStatus()
    this.schedulePublish()
  }

  private applyShow(value: unknown): void {
    const next = parseShow(value)
    if (!next) return
    if (next.revision < this.show.revision) return

    const prev = this.show
    const unchanged =
      next.revision === prev.revision &&
      next.playing === prev.playing &&
      next.bpm === prev.bpm &&
      next.startAtMs === prev.startAtMs &&
      next.lightMode === prev.lightMode &&
      next.track.id === prev.track.id &&
      next.seatCount === prev.seatCount &&
      next.palette.join(',') === prev.palette.join(',')
    this.totalNodes = next.seatCount > 0 ? next.seatCount : this.totalNodes
    if (unchanged) return

    this.show = next
    if (this.unlocked && this.clock?.hasLock) this.audio.handleShow(next)

    if (next.playing && !prev.playing) {
      const lead = Math.max(0, next.startAtMs - this.getSyncedTimeMs())
      this.addLog(
        'cue',
        `SHOW LIVE · ${next.track.name} · beat 0 in ${Math.round(lead)}ms`,
      )
    } else if (!next.playing && prev.playing) {
      this.addLog('cue', 'SHOW PAUSED — lights frozen')
    }
    if (next.lightMode !== prev.lightMode) {
      this.addLog('cue', `LIGHT · ${next.lightMode.toUpperCase()}`)
    }
    this.schedulePublish()
  }

  private handleLightCue(value: unknown): void {
    if (!value || typeof value !== 'object') return
    const v = value as Partial<LightCuePayload>
    if (typeof v.mode !== 'string' || !LIGHT_MODE_IDS.has(v.mode)) return
    const palette = Array.isArray(v.palette)
      ? v.palette.filter((color): color is string => typeof color === 'string' && HEX_RE.test(color))
      : []
    this.show = {
      ...this.show,
      lightMode: v.mode as LightMode,
      palette: palette.length > 0 ? palette : this.show.palette,
      updatedAtMs: Date.now(),
    }
    this.addLog('cue', `LIGHT CUE · ${v.mode.toUpperCase()}`)
    this.schedulePublish()
  }

  private handleZoneAssign(value: unknown): void {
    if (!value || typeof value !== 'object') return
    const v = value as Partial<ZoneAssignPayload>
    if (!Array.isArray(v.assignments)) return
    const mine = v.assignments.find((assignment) => assignment?.nodeId === this.nodeId)
    if (!mine) return
    const zone = parseZone(mine.zone)
    const seat = typeof mine.seatIndex === 'number' ? Math.max(1, Math.floor(mine.seatIndex)) : null
    if (!zone || seat === null) return

    const changed = this.seatIndex !== seat || this.zone !== zone
    this.seatIndex = seat
    this.zone = zone
    if (typeof v.seatCount === 'number') this.totalNodes = Math.max(1, Math.floor(v.seatCount))
    if (this.unlocked) this.audio.setSpatial(zone, seat)
    if (changed) this.addLog('cue', `ZONE ASSIGN · ${zone} · seat #${String(seat).padStart(2, '0')}`)
    this.schedulePublish()
  }

  private handlePong(value: unknown): void {
    const pong = parsePong(value)
    if (!pong || !this.clock) return
    const snapshot = this.clock.handlePong(pong)
    if (!snapshot) return
    this.syncSnapshot = {
      offsetMs: snapshot.offsetMs,
      accuracyMs: snapshot.accuracyMs,
      rttMs: snapshot.rttMs,
      samples: snapshot.samples,
    }
    this.sendSyncStatus()
    this.schedulePublish()
  }

  /* ─────────────────────────── Outbound status ─────────────────────────── */

  private sendHello(): void {
    if (!this.started) return
    const hello: HelloPayload = {
      nodeId: this.nodeId,
      role: 'guest',
      label: this.label,
      requestedSeat: this.requestedSeat,
      zone: this.requestedZone,
      audioUnlocked: this.audio.status.unlocked,
      accuracyMs: this.clock?.hasLock ? this.clock.getAccuracyMs() : undefined,
    }
    this.transport.send('HELLO', hello)
  }

  private sendSyncStatus(): void {
    if (!this.hostId || !this.clock?.hasLock) return
    const snapshot = this.clock.getSnapshot()
    this.transport.send(
      'SYNC_STATUS',
      {
        accuracyMs: snapshot.accuracyMs,
        rttMs: snapshot.rttMs,
        samples: snapshot.samples,
      },
      this.hostId,
    )
  }

  private sendStatus(): void {
    if (!this.hostId || !this.hostPresent) return
    const lightState = this.light.getState()
    const audioStatus = this.audio.status
    const snapshot = this.clock?.getSnapshot()
    this.transport.send(
      'NODE_STATUS',
      {
        nodeId: this.nodeId,
        seatIndex: this.seatIndex,
        zone: this.zone,
        accuracyMs: this.clock?.hasLock ? (snapshot?.accuracyMs ?? -1) : -1,
        rttMs: this.clock?.hasLock ? (snapshot?.rttMs ?? -1) : -1,
        audioUnlocked: this.audio.status.unlocked,
        lightMode: lightState.mode,
        lightColor: lightState.color,
        playing: this.show.playing,
        showRevision: this.show.revision,
        lastStartAtMs: audioStatus.lastStartAtMs,
        audioReady:
          this.show.track.kind === 'synth' || this.audio.hasTrack(this.show.track.id),
      },
      this.hostId,
    )
  }

  private sendShowAck(info: { startAtMs: number; localLeadMs: number; trackId: string }): void {
    if (!this.hostId || !this.unlocked) return
    if (info.startAtMs === this.lastAckedStartAt) return
    this.lastAckedStartAt = info.startAtMs
    this.transport.send(
      'SHOW_ACK',
      {
        startAtMs: info.startAtMs,
        localLeadMs: info.localLeadMs,
        audioReady:
          this.show.track.kind === 'synth' || this.audio.hasTrack(this.show.track.id),
      } satisfies ShowAckPayload,
      this.hostId,
    )
  }

  private checkHostHealth(): void {
    if (!this.hostId || !this.hostPresent) return
    if (Date.now() - this.lastHostSeenAt > HOST_TIMEOUT_MS) {
      this.hostPresent = false
      this.addLog('warn', 'Host beacon lost — holding last clock estimate')
      this.schedulePublish()
    }
  }

  /* ─────────────────────────── Audio transfer ─────────────────────────── */

  private handleAudioMeta(value: unknown): void {
    const meta = parseAudioMeta(value)
    if (!meta) return
    // A late/queued metadata frame for a superseded upload must not clobber
    // the current transfer. (SHOW_STATE always precedes its AUDIO_META.)
    if (this.show.track.kind === 'upload' && this.show.track.id !== meta.trackId) return
    if (this.incoming && this.incoming.trackId === meta.trackId) {
      this.incoming.meta = meta
      return
    }
    if (this.audio.hasTrack(meta.trackId)) {
      this.sendAudioAck(meta.trackId, true)
      return
    }
    this.incoming = {
      trackId: meta.trackId,
      meta,
      chunks: new Array<Uint8Array | null>(meta.chunks).fill(null),
      received: 0,
    }
    this.incomingPercent = 0
    this.addLog('info', `Incoming track · ${meta.name} · ${meta.chunks} chunks`)
    this.schedulePublish()
  }

  private handleAudioChunk(value: unknown): void {
    const chunk = parseAudioChunk(value)
    if (!chunk) return
    if (this.audio.hasTrack(chunk.trackId)) return
    if (this.incoming && this.incoming.trackId !== chunk.trackId) {
      // Ordered transfers: never let a stale chunk replace the active upload.
      return
    }
    if (!this.incoming) {
      if (this.show.track.kind === 'upload' && this.show.track.id !== chunk.trackId) return
      const fallbackName =
        this.show.track.id === chunk.trackId ? this.show.track.name : 'Incoming track'
      this.incoming = {
        trackId: chunk.trackId,
        meta: {
          trackId: chunk.trackId,
          name: fallbackName,
          mime: 'audio/mpeg',
          size: 0,
          chunks: chunk.total,
        },
        chunks: new Array<Uint8Array | null>(chunk.total).fill(null),
        received: 0,
      }
    }
    const incoming = this.incoming
    if (chunk.index >= incoming.chunks.length) return
    if (incoming.chunks[chunk.index] !== null) return
    try {
      incoming.chunks[chunk.index] = base64ToBytes(chunk.data)
    } catch {
      this.addLog('warn', 'Corrupt audio chunk ignored')
      return
    }
    incoming.received++
    this.incomingPercent = Math.min(99, Math.round((incoming.received / incoming.chunks.length) * 100))
    if (incoming.received % 4 === 0 || incoming.received === incoming.chunks.length) {
      this.schedulePublish()
    }
  }

  private handleAudioEnd(value: unknown): void {
    if (!value || typeof value !== 'object') return
    const v = value as { trackId?: unknown }
    if (typeof v.trackId !== 'string') return
    const incoming = this.incoming
    if (!incoming || incoming.trackId !== v.trackId) return

    const missing = incoming.chunks.findIndex((chunk) => chunk === null)
    if (incoming.received < incoming.chunks.length || missing !== -1) {
      this.addLog('error', `Track transfer incomplete · ${incoming.received}/${incoming.chunks.length} chunks`)
      this.sendAudioAck(v.trackId, false, 'incomplete chunk transfer')
      this.incoming = null
      this.incomingPercent = null
      this.schedulePublish()
      return
    }

    const totalSize = incoming.chunks.reduce((sum, chunk) => sum + (chunk?.byteLength ?? 0), 0)
    const merged = new Uint8Array(totalSize)
    let offset = 0
    for (const chunk of incoming.chunks) {
      if (!chunk) continue
      merged.set(chunk, offset)
      offset += chunk.byteLength
    }
    const meta = incoming.meta
    const data = merged.buffer
    this.incoming = null
    this.incomingPercent = 100
    this.schedulePublish()

    if (!this.unlocked) {
      this.pendingAudio = { trackId: v.trackId, data, meta }
      this.addLog('warn', 'Track buffered — unlock audio to decode and arm playback')
      return
    }
    void this.finishTrackDecode(v.trackId, data, meta)
  }

  private async finishTrackDecode(
    trackId: string,
    data: ArrayBuffer,
    meta: AudioMetaPayload,
  ): Promise<void> {
    try {
      const decoded = await this.audio.loadTrack(trackId, data, {
        name: meta.name,
        mime: meta.mime,
      })
      if (!decoded) {
        this.addLog('error', `Could not decode ${meta.name}`)
        this.sendAudioAck(trackId, false, 'decode failed')
        this.incomingPercent = null
        this.schedulePublish()
        return
      }
      this.addLog('info', `Track ready · ${meta.name}`)
      this.sendAudioAck(trackId, true)
      if (this.unlocked && this.clock?.hasLock && this.show.track.id === trackId) {
        this.audio.handleShow(this.show)
      }
      this.schedulePublish()
    } catch (event) {
      this.addLog('error', `Decode failed: ${errorText(event)}`)
      this.sendAudioAck(trackId, false, errorText(event))
      this.schedulePublish()
    }
  }

  private sendAudioAck(trackId: string, ok: boolean, error?: string): void {
    if (!this.hostId) return
    this.transport.send(
      'AUDIO_ACK',
      { trackId, ok, error } satisfies AudioAckPayload,
      this.hostId,
    )
  }

  /* ─────────────────────────── Snapshot / debug ─────────────────────────── */

  getSyncedTimeMs(): number {
    return this.clock ? this.clock.getSyncedTimeMs() : performance.now()
  }

  private addLog(level: LogEntry['level'], text: string): void {
    this.logs.unshift({ id: ++this.logId, at: Date.now(), level, text })
    if (this.logs.length > 100) this.logs.length = 100
    this.schedulePublish()
  }

  private schedulePublish(): void {
    if (this.publishQueued) return
    this.publishQueued = true
    queueMicrotask(() => {
      this.publishQueued = false
      this.snapshot = this.buildSnapshot()
      for (const listener of this.listeners) listener()
    })
  }

  private computeStatus(): GuestSnapshot['status'] {
    if (this.errorValue) return 'error'
    if (!this.started) return 'connecting'
    if (!this.hostId || !this.hostPresent) return 'discovering'
    if (!this.clock?.hasLock || !this.unlocked) return 'syncing'
    return this.clock.getAccuracyMs() <= SYNC_TARGET_MS ? 'locked' : 'syncing'
  }

  private buildSnapshot(): GuestSnapshot {
    const audioStatus = this.audio.status
    const lightState = this.light.getState()
    return {
      role: 'guest',
      status: this.computeStatus(),
      roomId: this.roomId,
      nodeId: this.nodeId,
      hostId: this.hostId,
      hostPresent: this.hostPresent,
      seatIndex: this.seatIndex,
      zone: this.zone,
      totalNodes: Math.max(1, this.totalNodes),
      sync: { ...this.syncSnapshot },
      unlocked: this.unlocked,
      playing: this.show.playing,
      show: {
        ...this.show,
        palette: [...this.show.palette],
        track: { ...this.show.track },
      },
      audio: {
        contextState: audioStatus.contextState,
        unlocked: audioStatus.unlocked,
        playing: audioStatus.playing,
        bufferReady:
          this.show.track.kind === 'synth' || this.audio.hasTrack(this.show.track.id),
        transferPercent: this.incomingPercent,
        lastStartAtMs: audioStatus.lastStartAtMs,
        lastLocalLeadMs: audioStatus.lastLocalLeadMs,
      },
      light: { ...lightState },
      wakeLock: this.wakeLock || this.light.wakeLockActive,
      transportMode: this.transportMode,
      transportDetail: { ...this.transportDetail },
      log: this.logs.map((entry) => ({ ...entry })),
      error: this.errorValue,
    }
  }

  private attachDebug(): void {
    window.__CROWDSYNC__ = {
      role: 'guest',
      roomId: this.roomId,
      nodeId: this.nodeId,
      version: 1,
      getSnapshot: () => this.snapshot,
      getClock: () => {
        const snapshot = this.clock?.getSnapshot()
        return {
          offsetMs: snapshot?.offsetMs ?? 0,
          accuracyMs: snapshot?.accuracyMs ?? 999,
          rttMs: snapshot?.rttMs ?? 0,
          samples: snapshot?.samples ?? 0,
          syncedNowMs: this.getSyncedTimeMs(),
          localNowMs: performance.now(),
          hostNowMs: this.clock ? this.clock.getSyncedTimeMs() : null,
        }
      },
      getLight: () => this.light.getState(),
    }
  }

  private detachDebug(): void {
    if (window.__CROWDSYNC__?.nodeId === this.nodeId) delete window.__CROWDSYNC__
  }
}
