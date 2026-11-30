import type { JsonValue, Room } from 'trystero'
import {
  APP_ID,
  PROTOCOL_VERSION,
  type Envelope,
  type MessageKind,
  type Role,
  type TransportMode,
} from './types'

/**
 * Hybrid logical message bus.
 *
 * Two physical adapters can carry the same logical envelope:
 *   1. BroadcastChannel — same-origin tabs/iframes, near-zero latency.
 *   2. Trystero (Nostr signaling + WebRTC DataChannel) — cross-device.
 *
 * Both advertise the same `Envelope.id`, so receivers dedupe duplicates.
 * Logical peer identity is always `Envelope.from` (a per-page nodeId), never
 * a transport-scoped peer id.
 */

type TransportKind = 'local' | 'p2p'

export type TransportLogLevel = 'info' | 'warn' | 'error'
export type TransportLog = (level: TransportLogLevel, message: string) => void

export interface TransportOptions {
  roomId: string
  nodeId: string
  role: Role
  mode?: TransportMode
  onMessage: (envelope: Envelope, via: TransportKind) => void
  /** Fired when a new physical peer appears; sessions answer with HELLO. */
  onPeerHint?: () => void
  onLog?: TransportLog
  onDetailChange?: (detail: { local: boolean; p2p: boolean }) => void
}

const MAX_SEEN = 800

function channelName(roomId: string): string {
  return `crowdsync:v1:${roomId}`
}

function parseEnvelope(data: unknown): Envelope | null {
  if (typeof data !== 'object' || data === null) return null
  const e = data as Record<string, unknown>
  if (e.v !== PROTOCOL_VERSION) return null
  if (typeof e.id !== 'string' || typeof e.from !== 'string' || typeof e.roomId !== 'string') {
    return null
  }
  if (e.role !== 'host' && e.role !== 'guest') return null
  if (typeof e.kind !== 'string') return null
  if (typeof e.sentAtPerf !== 'number') return null
  return data as unknown as Envelope
}

export class HybridTransport {
  readonly nodeId: string
  readonly roomId: string
  readonly role: Role
  readonly mode: TransportMode

  private readonly opts: TransportOptions
  private readonly seen = new Set<string>()
  private readonly seenOrder: string[] = []
  private seq = 0
  private bc: BroadcastChannel | null = null
  private room: Room | null = null
  private sendBus: ((data: JsonValue) => Promise<void[]>) | null = null
  private started = false
  private stopped = false
  private localActive = false
  private p2pActive = false
  private unsubscribers: Array<() => void> = []

  constructor(options: TransportOptions) {
    this.opts = options
    this.nodeId = options.nodeId
    this.roomId = options.roomId.toUpperCase()
    this.role = options.role
    this.mode = options.mode ?? 'hybrid'
  }

  get detail(): { local: boolean; p2p: boolean } {
    return { local: this.localActive, p2p: this.p2pActive }
  }

  async start(): Promise<void> {
    if (this.started) return
    this.started = true
    this.stopped = false

    if (this.mode === 'hybrid' || this.mode === 'local') {
      this.startLocal()
    }
    if (this.mode === 'hybrid' || this.mode === 'p2p') {
      // P2P is best-effort and must never block local readiness.
      void this.startP2P()
    }
    this.emitDetail()
  }

  stop(): void {
    this.stopped = true
    this.started = false
    if (this.bc) {
      try {
        this.bc.close()
      } catch {
        /* ignore */
      }
      this.bc = null
    }
    this.localActive = false

    for (const unsub of this.unsubscribers) {
      try {
        unsub()
      } catch {
        /* ignore */
      }
    }
    this.unsubscribers = []

    const room = this.room
    this.room = null
    this.sendBus = null
    this.p2pActive = false
    if (room) {
      void room.leave().catch(() => undefined)
    }
    this.emitDetail()
  }

  /** Send one logical envelope over every active adapter. */
  send<T>(kind: MessageKind, payload: T, to?: string): void {
    if (!this.started) return
    const envelope: Envelope<T> = {
      v: PROTOCOL_VERSION,
      id: `${this.nodeId}:${++this.seq}`,
      roomId: this.roomId,
      from: this.nodeId,
      role: this.role,
      kind,
      sentAtPerf: performance.now(),
      payload,
    }
    if (to) envelope.to = to

    if (this.bc) {
      try {
        this.bc.postMessage(envelope)
      } catch (error) {
        this.log('warn', `Local send failed: ${errorText(error)}`)
      }
    }
    if (this.sendBus) {
      // JSON action: payloads are JSON-safe (audio samples travel as base64).
      void this.sendBus(envelope as unknown as JsonValue).catch((error: unknown) => {
        this.log('warn', `P2P send failed: ${errorText(error)}`)
      })
    }
  }

  private startLocal(): void {
    if (typeof BroadcastChannel === 'undefined') {
      this.log('warn', 'BroadcastChannel unavailable — local bus disabled')
      return
    }
    try {
      const bc = new BroadcastChannel(channelName(this.roomId))
      bc.onmessage = (event: MessageEvent<unknown>) => {
        this.receive(event.data, 'local')
      }
      this.bc = bc
      this.localActive = true
      this.log('info', 'Local BroadcastChannel bus online')
    } catch (error) {
      this.log('warn', `BroadcastChannel failed: ${errorText(error)}`)
    }
  }

  private async startP2P(): Promise<void> {
    try {
      const { joinRoom } = await import('trystero')
      if (this.stopped) return

      const room = joinRoom({ appId: APP_ID }, `${APP_ID}-${this.roomId}`)
      if (this.stopped) {
        void room.leave().catch(() => undefined)
        return
      }
      this.room = room

      const [sendBus, onBus] = room.makeAction<JsonValue>('bus')
      this.sendBus = sendBus
      onBus((data, _peerId) => {
        this.receive(data, 'p2p')
      })

      room.onPeerJoin(() => {
        this.opts.onPeerHint?.()
      })
      room.onPeerLeave(() => {
        // Presence expiry is logical (HELLO heartbeat); nothing to do here.
      })

      this.p2pActive = true
      this.emitDetail()
      this.log('info', 'P2P WebRTC signaling online')
      this.opts.onPeerHint?.()
    } catch (error) {
      this.p2pActive = false
      this.emitDetail()
      this.log('warn', `P2P unavailable, continuing local-only: ${errorText(error)}`)
    }
  }

  private receive(raw: unknown, via: TransportKind): void {
    const envelope = parseEnvelope(raw)
    if (!envelope) return
    if (envelope.roomId !== this.roomId) return
    if (envelope.from === this.nodeId) return

    if (this.seen.has(envelope.id)) return
    this.seen.add(envelope.id)
    this.seenOrder.push(envelope.id)
    if (this.seenOrder.length > MAX_SEEN) {
      const oldest = this.seenOrder.shift()
      if (oldest) this.seen.delete(oldest)
    }

    this.opts.onMessage(envelope, via)
  }

  private emitDetail(): void {
    this.opts.onDetailChange?.({ local: this.localActive, p2p: this.p2pActive })
  }

  private log(level: TransportLogLevel, message: string): void {
    this.opts.onLog?.(level, message)
  }
}

function errorText(error: unknown): string {
  if (error instanceof Error) return error.message
  return String(error)
}
