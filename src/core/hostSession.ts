import { AudioEngine, SYNTH_PRESETS } from './audioEngine'
import { bytesToBase64, formatBytes } from './base64'
import { appUrl } from '../lib/params'
import { clamp, createInitialShow, createNodeId, defaultZoneForSeat, seatLabel } from './showMath'
import { HybridTransport } from './transport'
import {
  AUDIO_CHUNK_BYTES,
  BPM_MAX,
  BPM_MIN,
  HEARTBEAT_MS,
  MAX_AUDIO_BYTES,
  NODE_TIMEOUT_MS,
  SHOW_LEAD_MS,
  ZONES,
  type AudioAckPayload,
  type AudioChunkPayload,
  type AudioEndPayload,
  type AudioMetaPayload,
  type Envelope,
  type HelloPayload,
  type HostSnapshot,
  type LightMode,
  type LogEntry,
  type NodeInfo,
  type NodeStatusPayload,
  type ShowAckPayload,
  type ShowState,
  type SyncPingPayload,
  type SyncStatusPayload,
  type TransferState,
  type TransportMode,
  type WelcomePayload,
  type Zone,
} from './types'

const HEX_RE = /^#[0-9a-fA-F]{6}$/

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function parseHello(value: unknown): HelloPayload | null {
  if (!value || typeof value !== 'object') return null
  const v = value as Record<string, unknown>
  if (typeof v.nodeId !== 'string' || typeof v.label !== 'string') return null
  if (v.role !== 'host' && v.role !== 'guest') return null
  const requestedSeat =
    typeof v.requestedSeat === 'number' && Number.isFinite(v.requestedSeat)
      ? Math.max(1, Math.floor(v.requestedSeat))
      : undefined
  return {
    nodeId: v.nodeId,
    role: v.role,
    label: v.label,
    requestedSeat,
    zone: ZONES.includes(v.zone as Zone) ? (v.zone as Zone) : undefined,
    audioUnlocked: v.audioUnlocked === true,
    accuracyMs: typeof v.accuracyMs === 'number' ? v.accuracyMs : undefined,
  }
}

function parsePing(value: unknown): SyncPingPayload | null {
  if (!value || typeof value !== 'object') return null
  const v = value as Record<string, unknown>
  if (typeof v.nonce !== 'string' || typeof v.t0 !== 'number') return null
  return { nonce: v.nonce, t0: v.t0 }
}

function parseNodeStatus(value: unknown): NodeStatusPayload | null {
  if (!value || typeof value !== 'object') return null
  const v = value as Record<string, unknown>
  if (typeof v.accuracyMs !== 'number' || typeof v.rttMs !== 'number') return null
  return {
    nodeId: typeof v.nodeId === 'string' ? v.nodeId : '',
    seatIndex: typeof v.seatIndex === 'number' ? Math.max(1, Math.floor(v.seatIndex)) : 1,
    zone: ZONES.includes(v.zone as Zone) ? (v.zone as Zone) : 'ALL',
    accuracyMs: v.accuracyMs,
    rttMs: v.rttMs,
    audioUnlocked: v.audioUnlocked === true,
    lightMode: typeof v.lightMode === 'string' ? (v.lightMode as LightMode) : 'idle',
    lightColor: typeof v.lightColor === 'string' && HEX_RE.test(v.lightColor) ? v.lightColor : '#07080D',
    playing: v.playing === true,
    showRevision: typeof v.showRevision === 'number' ? v.showRevision : 0,
    lastStartAtMs: typeof v.lastStartAtMs === 'number' ? v.lastStartAtMs : 0,
    audioReady: v.audioReady === true,
  }
}

function nextFreeSeat(used: Set<number>): number {
  for (let seat = 1; seat < 100; seat++) if (!used.has(seat)) return seat
  return 99
}

function labelFromId(nodeId: string): string {
  return `NODE-${nodeId.slice(-4).toUpperCase()}`
}

function durationLabel(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000))
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
}

export class HostSession {
  readonly roomId: string
  readonly nodeId: string
  readonly label: string
  readonly qrUrl: string

  private readonly transportMode: TransportMode
  private readonly transport: HybridTransport
  private readonly audio: AudioEngine
  private readonly listeners = new Set<() => void>()

  private show: ShowState
  private nodes = new Map<string, NodeInfo>()
  private logs: LogEntry[] = []
  private logId = 0
  private status: HostSnapshot['status'] = 'boot'
  private snapshot: HostSnapshot
  private transportDetail = { local: false, p2p: false }
  private errorTextValue: string | undefined
  private started = false
  private publishQueued = false
  private heartbeatTimer: number | null = null
  private pruneTimer: number | null = null

  private uploadPayload: { meta: AudioMetaPayload; data: ArrayBuffer } | null = null
  private transfer: TransferState | null = null
  private transferReady = new Set<string>()
  private transferToken = 0

  private readonly error = (event: unknown): string => errorText(event)

  constructor(roomId: string, transportMode: TransportMode = 'hybrid') {
    this.roomId = roomId.toUpperCase()
    this.nodeId = createNodeId()
    this.label = `HOST-${this.nodeId.slice(-4).toUpperCase()}`
    this.transportMode = transportMode
    this.show = createInitialShow(this.nodeId)
    this.qrUrl = appUrl(`/join/${this.roomId}`)

    this.audio = new AudioEngine({
      getSyncedTimeMs: () => performance.now(),
      onStatus: () => this.schedulePublish(),
      onSchedule: (info) => {
        this.addLog('info', `Local audio armed · +${Math.round(info.localLeadMs)}ms`)
      },
    })

    this.transport = new HybridTransport({
      roomId: this.roomId,
      nodeId: this.nodeId,
      role: 'host',
      mode: transportMode,
      onMessage: (envelope, via) => this.handleMessage(envelope, via),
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

  getSnapshot = (): HostSnapshot => this.snapshot

  getAudioEngine(): AudioEngine {
    return this.audio
  }

  async start(): Promise<void> {
    if (this.started) return
    this.started = true
    this.addLog('info', `Host booting · room ${this.roomId} · ${this.transportMode}`)
    try {
      await this.transport.start()
      if (!this.started) return
      this.transportDetail = this.transport.detail
      this.status = 'ready'
      this.attachDebug()
      this.sendHello()
      this.heartbeatTimer = window.setInterval(() => this.sendHello(), HEARTBEAT_MS)
      this.pruneTimer = window.setInterval(() => this.pruneNodes(), 2_000)
      this.addLog('info', 'Host console ready — waiting for nodes')
    } catch (event) {
      this.status = 'error'
      this.errorTextValue = errorText(event)
      this.addLog('error', `Host failed to start: ${this.errorTextValue}`)
    }
    this.schedulePublish()
  }

  stop(): void {
    if (!this.started) return
    this.started = false
    this.transferToken++
    if (this.heartbeatTimer !== null) window.clearInterval(this.heartbeatTimer)
    if (this.pruneTimer !== null) window.clearInterval(this.pruneTimer)
    this.heartbeatTimer = null
    this.pruneTimer = null
    this.audio.dispose()
    this.transport.stop()
    this.detachDebug()
    this.listeners.clear()
  }

  /* ─────────────────────────── Transport handlers ─────────────────────────── */

  private handleMessage(envelope: Envelope, via: 'local' | 'p2p'): void {
    if (!this.started) return
    if (envelope.to && envelope.to !== this.nodeId) return
    if (envelope.role !== 'guest') return

    const existing = this.nodes.get(envelope.from)
    if (existing) {
      existing.lastSeenMs = Date.now()
      if (existing.connectedVia !== via) existing.connectedVia = 'hybrid'
    }

    switch (envelope.kind) {
      case 'HELLO':
        this.handleHello(envelope, via)
        break
      case 'SYNC_PING':
        this.handleSyncPing(envelope)
        break
      case 'SYNC_STATUS':
        this.handleSyncStatus(envelope, via)
        break
      case 'NODE_STATUS':
        this.handleNodeStatus(envelope, via)
        break
      case 'SHOW_ACK':
        this.handleShowAck(envelope)
        break
      case 'AUDIO_ACK':
        this.handleAudioAck(envelope)
        break
      default:
        break
    }
  }

  private handleHello(envelope: Envelope, via: 'local' | 'p2p'): void {
    const hello = parseHello(envelope.payload)
    if (!hello) return
    const { node, created } = this.upsertGuest(envelope, hello, via)
    if (created) {
      this.addLog('info', `${node.label} joined · seat ${seatLabel(node.seatIndex)} · ${node.connectedVia}`)
      const show = this.patchShow({ seatCount: this.nodes.size })
      this.sendWelcome(node, show)
      this.broadcastShow()
      if (this.uploadPayload) void this.sendStoredAudioTo(node.nodeId)
    } else {
      this.sendWelcome(node, this.show)
    }
    this.schedulePublish()
  }

  private handleSyncPing(envelope: Envelope): void {
    const ping = parsePing(envelope.payload)
    if (!ping) return
    const t1 = performance.now()
    const t2 = performance.now()
    this.transport.send('SYNC_PONG', { nonce: ping.nonce, t0: ping.t0, t1, t2 }, envelope.from)
  }

  private handleSyncStatus(envelope: Envelope, via: 'local' | 'p2p'): void {
    const v = envelope.payload as Partial<SyncStatusPayload> | null
    if (!v || typeof v.accuracyMs !== 'number' || typeof v.rttMs !== 'number') return
    let node = this.nodes.get(envelope.from)
    if (!node) {
      node = this.upsertGuest(
        envelope,
        {
          nodeId: envelope.from,
          role: 'guest',
          label: labelFromId(envelope.from),
          audioUnlocked: false,
        },
        via,
      ).node
    }
    node.accuracyMs = clamp(v.accuracyMs, 0, 9_999)
    node.rttMs = clamp(v.rttMs, 0, 9_999)
    this.schedulePublish()
  }

  private handleNodeStatus(envelope: Envelope, via: 'local' | 'p2p'): void {
    const status = parseNodeStatus(envelope.payload)
    if (!status) return
    const { node } = this.upsertGuest(envelope, {
      nodeId: envelope.from,
      role: 'guest',
      label: labelFromId(envelope.from),
      requestedSeat: status.seatIndex,
      zone: status.zone,
      audioUnlocked: status.audioUnlocked,
    }, via)
    node.accuracyMs = status.accuracyMs >= 0 ? clamp(status.accuracyMs, 0, 9_999) : node.accuracyMs
    node.rttMs = status.rttMs >= 0 ? clamp(status.rttMs, 0, 9_999) : node.rttMs
    node.audioUnlocked = status.audioUnlocked
    node.audioReady = status.audioReady
    node.lightMode = status.lightMode
    node.lightColor = status.lightColor
    node.playing = status.playing
    node.showRevision = Math.max(node.showRevision, status.showRevision)
    node.lastStartAtMs = status.lastStartAtMs > 0 ? status.lastStartAtMs : node.lastStartAtMs
    this.schedulePublish()
  }

  private handleShowAck(envelope: Envelope): void {
    const ack = envelope.payload as Partial<ShowAckPayload> | null
    if (!ack || typeof ack.startAtMs !== 'number' || typeof ack.localLeadMs !== 'number') return
    const node = this.nodes.get(envelope.from)
    if (!node) return
    const isNewStart = node.lastStartAtMs !== ack.startAtMs
    node.lastStartAtMs = ack.startAtMs
    node.audioReady = ack.audioReady === true
    node.playing = ack.startAtMs > 0
    node.showRevision = Math.max(node.showRevision, this.show.revision)
    if (isNewStart && ack.startAtMs > 0) {
      this.addLog('cue', `${node.label} armed · +${Math.round(ack.localLeadMs)}ms`)
    }
    this.schedulePublish()
  }

  private handleAudioAck(envelope: Envelope): void {
    const ack = envelope.payload as Partial<AudioAckPayload> | null
    if (!ack || typeof ack.trackId !== 'string') return
    if (!this.uploadPayload || ack.trackId !== this.uploadPayload.meta.trackId) return
    const node = this.nodes.get(envelope.from)
    if (!node) return
    node.audioReady = ack.ok === true
    if (ack.ok) {
      this.transferReady.add(node.nodeId)
      this.addLog('info', `${node.label} decoded track · ${formatBytes(this.uploadPayload.meta.size)}`)
    } else {
      this.addLog('error', `${node.label} failed to decode track: ${ack.error ?? 'unknown error'}`)
    }
    if (this.transfer && this.transfer.trackId === ack.trackId) {
      this.transfer = {
        ...this.transfer,
        readyPeers: this.transferReady.size,
        totalPeers: this.nodes.size,
      }
      if (this.transferReady.size === this.nodes.size && this.nodes.size > 0) {
        this.addLog('cue', `Track synced on all ${this.nodes.size} nodes`)
      }
    }
    this.schedulePublish()
  }

  private upsertGuest(
    envelope: Envelope,
    hello: HelloPayload,
    via: 'local' | 'p2p' = 'local',
  ): { node: NodeInfo; created: boolean } {
    const existing = this.nodes.get(envelope.from)
    const now = Date.now()
    if (existing) {
      existing.label = hello.label || existing.label
      existing.audioUnlocked = hello.audioUnlocked
      if (existing.connectedVia !== via) existing.connectedVia = 'hybrid'
      if (this.transfer) existing.audioReady = this.transferReady.has(existing.nodeId)
      return { node: existing, created: false }
    }

    const used = new Set([...this.nodes.values()].map((node) => node.seatIndex))
    const requested =
      hello.requestedSeat && hello.requestedSeat >= 1 && hello.requestedSeat < 100
        ? hello.requestedSeat
        : undefined
    const seatIndex = requested && !used.has(requested) ? requested : nextFreeSeat(used)
    const zone = hello.zone && ZONES.includes(hello.zone) ? hello.zone : defaultZoneForSeat(seatIndex)

    const node: NodeInfo = {
      nodeId: envelope.from,
      label: hello.label || labelFromId(envelope.from),
      seatIndex,
      zone,
      accuracyMs: hello.accuracyMs !== undefined ? clamp(hello.accuracyMs, 0, 9_999) : -1,
      rttMs: -1,
      audioUnlocked: hello.audioUnlocked,
      audioReady: false,
      lightMode: 'idle',
      lightColor: '#07080D',
      playing: false,
      showRevision: 0,
      lastStartAtMs: 0,
      lastSeenMs: now,
      joinedAtMs: now,
      connectedVia: via,
      requestedSeat: requested,
    }
    this.nodes.set(envelope.from, node)
    return { node, created: true }
  }

  /* ─────────────────────────── Show actions ─────────────────────────── */

  play(): void {
    if (this.show.track.kind === 'upload' && !this.audio.hasTrack(this.show.track.id)) {
      this.addLog('error', 'Cannot play — uploaded track is not decoded yet')
      return
    }
    void this.audio.unlock().then(
      (ok) => {
        if (ok) this.schedulePublish()
      },
      (event: unknown) => this.addLog('error', `Audio unlock failed: ${this.error(event)}`),
    )
    const startAtMs = performance.now() + SHOW_LEAD_MS
    const lightMode = this.show.lightMode === 'idle' ? 'color-wave' : this.show.lightMode
    this.commitShow({ playing: true, startAtMs, lightMode })
    this.addLog('cue', `SHOW PLAY · 1.5s lookahead · ${this.show.bpm} BPM`)
  }

  pause(): void {
    if (!this.show.playing) return
    this.commitShow({ playing: false, startAtMs: 0 })
    this.addLog('cue', 'SHOW PAUSED — silence, lights frozen')
  }

  stopShow(): void {
    this.commitShow({ playing: false, startAtMs: 0, lightMode: 'idle' })
    this.addLog('cue', 'SHOW STOPPED — all nodes standing by')
  }

  setBpm(value: number): void {
    const bpm = clamp(Math.round(value), BPM_MIN, BPM_MAX)
    if (bpm === this.show.bpm) return
    const wasPlaying = this.show.playing
    const startAtMs = wasPlaying ? performance.now() + SHOW_LEAD_MS : 0
    this.commitShow({ bpm, startAtMs })
    this.addLog('info', `Tempo ${bpm} BPM${wasPlaying ? ' · grid re-armed +1.5s' : ''}`)
  }

  setSynthTrack(presetId: string): void {
    const preset = SYNTH_PRESETS.find((item) => item.id === presetId)
    if (!preset) return
    const wasPlaying = this.show.playing
    this.commitShow({
      bpm: preset.bpm,
      startAtMs: wasPlaying ? performance.now() + SHOW_LEAD_MS : 0,
      track: {
        id: preset.id,
        kind: 'synth',
        name: preset.name,
        preset: preset.id,
        durationMs: 0,
      },
    })
    this.addLog('info', `Synth selected · ${preset.name} · ${preset.bpm} BPM`)
  }

  setLightMode(mode: LightMode): void {
    if (this.show.lightMode === mode) return
    this.commitShow({ lightMode: mode })
    this.addLog('cue', `Light cue · ${mode.toUpperCase()}`)
  }

  setPalette(colors: string[]): void {
    const palette = colors.filter((color) => HEX_RE.test(color)).slice(0, 6)
    if (palette.length === 0) return
    this.commitShow({ palette })
    this.addLog('cue', `Palette updated · ${palette.length} colors`)
  }

  async unlockAudio(): Promise<boolean> {
    try {
      const ok = await this.audio.unlock()
      this.addLog(ok ? 'info' : 'warn', ok ? 'Host audio context running' : 'Host audio still locked')
      this.schedulePublish()
      return ok
    } catch (event) {
      this.addLog('error', `Audio unlock failed: ${this.error(event)}`)
      return false
    }
  }

  triggerSweepTest(): void {
    void this.audio.unlock().then(
      (ok) => {
        if (!ok) return
        this.audio.triggerSweepTest()
        this.addLog('info', 'Spatial sweep test fired on host output')
      },
      (event: unknown) => this.addLog('error', `Sweep failed: ${this.error(event)}`),
    )
  }

  async uploadTrack(file: File): Promise<{ ok: boolean; error?: string }> {
    if (!file || file.size === 0) return { ok: false, error: 'Empty file' }
    const isAudio = file.type.startsWith('audio/') || /\.(mp3|wav)$/i.test(file.name)
    if (!isAudio) return { ok: false, error: 'Choose an MP3 or WAV file' }
    if (file.size > MAX_AUDIO_BYTES) {
      return { ok: false, error: `File exceeds ${formatBytes(MAX_AUDIO_BYTES)} limit` }
    }

    try {
      await this.audio.unlock().catch(() => false)
      const bytes = await file.arrayBuffer()
      const trackId = `upload-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
      const mime = file.type || (/\.wav$/i.test(file.name) ? 'audio/wav' : 'audio/mpeg')
      const decoded = await this.audio.loadTrack(trackId, bytes.slice(0), {
        name: file.name,
        mime,
      })
      if (!decoded) return { ok: false, error: 'Could not decode this audio file' }

      const chunks = Math.ceil(bytes.byteLength / AUDIO_CHUNK_BYTES)
      const meta: AudioMetaPayload = {
        trackId,
        name: file.name,
        mime,
        size: bytes.byteLength,
        chunks,
        durationMs: decoded.durationMs,
      }
      this.uploadPayload = { meta, data: bytes }
      this.transferReady.clear()
      for (const node of this.nodes.values()) node.audioReady = false
      this.transfer = {
        trackId,
        name: file.name,
        totalChunks: chunks,
        chunksSent: 0,
        percent: 0,
        readyPeers: 0,
        totalPeers: this.nodes.size,
        active: true,
        bytes: meta.size,
      }
      this.commitShow({
        playing: false,
        startAtMs: 0,
        track: {
          id: trackId,
          kind: 'upload',
          name: file.name,
          mime,
          size: meta.size,
          durationMs: decoded.durationMs,
        },
      })
      this.addLog(
        'info',
        `Track loaded · ${file.name} · ${formatBytes(meta.size)} · ${durationLabel(decoded.durationMs)}`,
      )
      void this.broadcastAudio(meta, bytes)
      return { ok: true }
    } catch (event) {
      const message = this.error(event)
      this.addLog('error', `Upload failed: ${message}`)
      return { ok: false, error: message }
    }
  }

  assignZone(nodeId: string, zone: Zone): void {
    const node = this.nodes.get(nodeId)
    if (!node || node.zone === zone) return
    node.zone = zone
    this.broadcastZones()
    this.addLog('cue', `${node.label} → ZONE ${zone}`)
    this.schedulePublish()
  }

  cycleZone(nodeId: string): void {
    const node = this.nodes.get(nodeId)
    if (!node) return
    const order: Zone[] = ['ALL', 'LEFT', 'RIGHT', 'SUB', 'WAVE']
    const index = order.indexOf(node.zone)
    this.assignZone(nodeId, order[(index + 1) % order.length])
  }

  /* ─────────────────────────── Audio transfer ─────────────────────────── */

  private async broadcastAudio(meta: AudioMetaPayload, data: ArrayBuffer): Promise<void> {
    const token = ++this.transferToken
    this.transport.send('AUDIO_META', meta)
    for (let index = 0; index < meta.chunks; index++) {
      if (!this.started || token !== this.transferToken) return
      const start = index * AUDIO_CHUNK_BYTES
      const end = Math.min(start + AUDIO_CHUNK_BYTES, data.byteLength)
      const payload: AudioChunkPayload = {
        trackId: meta.trackId,
        index,
        total: meta.chunks,
        data: bytesToBase64(new Uint8Array(data, start, end - start)),
      }
      this.transport.send('AUDIO_CHUNK', payload)
      if (this.transfer && this.transfer.trackId === meta.trackId) {
        this.transfer = {
          ...this.transfer,
          chunksSent: index + 1,
          percent: Math.round(((index + 1) / meta.chunks) * 100),
          active: index + 1 < meta.chunks,
        }
        this.schedulePublish()
      }
      if (index % 4 === 0) await delay(4)
    }
    this.transport.send('AUDIO_END', { trackId: meta.trackId } satisfies AudioEndPayload)
    if (this.transfer && this.transfer.trackId === meta.trackId) {
      this.transfer = { ...this.transfer, percent: 100, active: false }
    }
    this.addLog('info', `Track transfer complete · ${meta.chunks} chunks broadcast`)
    this.schedulePublish()
  }

  private async sendStoredAudioTo(nodeId: string): Promise<void> {
    const payload = this.uploadPayload
    if (!payload) return
    const node = this.nodes.get(nodeId)
    if (!node) return
    this.addLog('info', `Sending stored track to ${node.label}`)
    node.audioReady = false
    this.transport.send('AUDIO_META', payload.meta, nodeId)
    for (let index = 0; index < payload.meta.chunks; index++) {
      if (!this.started || !this.nodes.has(nodeId)) return
      const start = index * AUDIO_CHUNK_BYTES
      const end = Math.min(start + AUDIO_CHUNK_BYTES, payload.data.byteLength)
      this.transport.send(
        'AUDIO_CHUNK',
        {
          trackId: payload.meta.trackId,
          index,
          total: payload.meta.chunks,
          data: bytesToBase64(new Uint8Array(payload.data, start, end - start)),
        } satisfies AudioChunkPayload,
        nodeId,
      )
      if (index % 4 === 0) await delay(4)
    }
    this.transport.send('AUDIO_END', { trackId: payload.meta.trackId }, nodeId)
    this.schedulePublish()
  }

  /* ─────────────────────────── Roster utilities ─────────────────────────── */

  private sendHello(): void {
    if (!this.started) return
    this.transport.send('HELLO', {
      nodeId: this.nodeId,
      role: 'host',
      label: this.label,
      audioUnlocked: this.audio.status.unlocked,
      accuracyMs: 0,
    } satisfies HelloPayload)
  }

  private sendWelcome(node: NodeInfo, show: ShowState): void {
    this.transport.send(
      'WELCOME',
      {
        hostId: this.nodeId,
        hostLabel: this.label,
        seatIndex: node.seatIndex,
        zone: node.zone,
        seatCount: this.nodes.size,
        show,
        hostNowMs: performance.now(),
      } satisfies WelcomePayload,
      node.nodeId,
    )
  }

  private broadcastShow(): void {
    this.transport.send('SHOW_STATE', this.show)
  }

  private broadcastZones(): void {
    this.transport.send('ZONE_ASSIGN', {
      assignments: [...this.nodes.values()].map((node) => ({
        nodeId: node.nodeId,
        seatIndex: node.seatIndex,
        zone: node.zone,
      })),
      seatCount: this.nodes.size,
    })
  }

  private patchShow(patch: Partial<ShowState>): ShowState {
    this.show = {
      ...this.show,
      ...patch,
      revision: this.show.revision + 1,
      updatedAtMs: Date.now(),
      updatedBy: this.nodeId,
    }
    this.audio.handleShow(this.show)
    this.schedulePublish()
    return this.show
  }

  private commitShow(patch: Partial<ShowState>): void {
    this.patchShow(patch)
    this.broadcastShow()
  }

  private pruneNodes(): void {
    if (!this.started) return
    const cutoff = Date.now() - NODE_TIMEOUT_MS
    let removed = false
    for (const [nodeId, node] of this.nodes) {
      if (node.lastSeenMs < cutoff) {
        this.nodes.delete(nodeId)
        this.transferReady.delete(nodeId)
        this.addLog('warn', `${node.label} lost · seat ${seatLabel(node.seatIndex)}`)
        removed = true
      }
    }
    if (!removed) return

    const ordered = [...this.nodes.values()].sort((a, b) => a.joinedAtMs - b.joinedAtMs)
    ordered.forEach((node, index) => {
      node.seatIndex = index + 1
    })
    if (this.transfer) {
      this.transfer = {
        ...this.transfer,
        readyPeers: this.transferReady.size,
        totalPeers: this.nodes.size,
      }
    }
    this.patchShow({ seatCount: this.nodes.size })
    this.broadcastZones()
    this.broadcastShow()
  }

  /* ─────────────────────────── Snapshot / debug ─────────────────────────── */

  private addLog(level: LogEntry['level'], text: string): void {
    this.logs.unshift({ id: ++this.logId, at: Date.now(), level, text })
    if (this.logs.length > 120) this.logs.length = 120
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

  private buildSnapshot(): HostSnapshot {
    const nodes = [...this.nodes.values()]
      .sort((a, b) => a.seatIndex - b.seatIndex)
      .map((node) => ({ ...node }))
    const withAccuracy = nodes.filter((node) => node.accuracyMs >= 0)
    const avgAccuracyMs =
      withAccuracy.length > 0
        ? withAccuracy.reduce((sum, node) => sum + node.accuracyMs, 0) / withAccuracy.length
        : null
    const withRtt = nodes.filter((node) => node.rttMs >= 0)
    const avgRttMs =
      withRtt.length > 0 ? withRtt.reduce((sum, node) => sum + node.rttMs, 0) / withRtt.length : null
    const audioStatus = this.audio.status

    return {
      role: 'host',
      status: this.status,
      roomId: this.roomId,
      nodeId: this.nodeId,
      hostId: this.nodeId,
      transportMode: this.transportMode,
      transportDetail: { ...this.transportDetail },
      nodes,
      show: {
        ...this.show,
        palette: [...this.show.palette],
        track: { ...this.show.track },
      },
      avgAccuracyMs,
      avgRttMs,
      audio: {
        contextState: audioStatus.contextState,
        unlocked: audioStatus.unlocked,
        playing: audioStatus.playing,
        trackReady:
          this.show.track.kind === 'synth' || this.audio.hasTrack(this.show.track.id),
        transfer: this.transfer ? { ...this.transfer } : null,
        decodedPeers: nodes.filter((node) => node.audioReady).length,
        guestPeers: nodes.length,
        analyserBass: this.audio.getBassEnergy(),
      },
      qrUrl: this.qrUrl,
      log: this.logs.map((entry) => ({ ...entry })),
      error: this.errorTextValue,
    }
  }

  private attachDebug(): void {
    window.__CROWDSYNC__ = {
      role: 'host',
      roomId: this.roomId,
      nodeId: this.nodeId,
      version: 1,
      getSnapshot: () => this.snapshot,
      getClock: () => ({
        offsetMs: 0,
        accuracyMs: 0,
        rttMs: 0,
        samples: 0,
        syncedNowMs: performance.now(),
        localNowMs: performance.now(),
        hostNowMs: performance.now(),
      }),
      getLight: () => null,
    }
  }

  private detachDebug(): void {
    if (window.__CROWDSYNC__?.nodeId === this.nodeId) delete window.__CROWDSYNC__
  }
}
