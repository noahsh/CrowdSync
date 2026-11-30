import type { SyncPingPayload, SyncPongPayload } from './types'

/**
 * NTP/Cristian clock synchronization primitives.
 *
 * Timeline:
 *   guest t0 ──ping──▶ host t1 ──processing──▶ host t2 ──pong──▶ guest t3
 *
 *   RTT    = (t3 - t0) - (t2 - t1)
 *   offset = ((t1 - t0) + (t2 - t3)) / 2   // hostClock - guestClock
 *
 * All timestamps are monotonic performance.now() values from each device.
 */

export interface ClockSample {
  t0: number
  t1: number
  t2: number
  t3: number
  rtt: number
  offset: number
  recordedAt: number
}

export interface ClockFilterSnapshot {
  offsetMs: number
  accuracyMs: number
  rttMs: number
  samples: number
  windowSize: number
  /** How many samples survived outlier trimming. */
  kept: number
}

export const DEFAULT_WINDOW_SIZE = 12
export const TRIM_RATIO = 0.25
export const MIN_ACCURACY_MS = 0.3
export const EMA_ALPHA = 0.4

/** Compute a single clock sample from a completed ping/pong exchange. */
export function computeClockSample(
  t0: number,
  t1: number,
  t2: number,
  t3: number,
  recordedAt = t3,
): ClockSample | null {
  if (![t0, t1, t2, t3].every(Number.isFinite)) return null
  if (t2 < t1) return null
  if (t3 < t0) return null

  const serverProcessing = t2 - t1
  const rtt = (t3 - t0) - serverProcessing
  if (rtt < -1 || serverProcessing < 0) return null

  const offset = (t1 - t0 + (t2 - t3)) / 2
  return {
    t0,
    t1,
    t2,
    t3,
    rtt: Math.max(0, rtt),
    offset,
    recordedAt,
  }
}

function weightedStats(samples: ClockSample[]): {
  offset: number
  rtt: number
  kept: number
} {
  if (samples.length === 0) return { offset: 0, rtt: 0, kept: 0 }

  // Outlier rejection happens on RTT, not offset: a jitter spike inflates
  // round-trip (and therefore offset uncertainty) far more reliably than it
  // shifts the computed midpoint.
  const sorted = [...samples].sort((a, b) => a.rtt - b.rtt || a.offset - b.offset)
  const trim = Math.floor(sorted.length * TRIM_RATIO)
  const kept = sorted.length - trim * 2 > 0 ? sorted.slice(trim, sorted.length - trim) : sorted
  const chosen = kept.length > 0 ? kept : sorted

  let weightSum = 0
  let offsetSum = 0
  let rttSum = 0
  for (const s of chosen) {
    // Inverse-RTT weighting: the cleanest samples dominate, but every
    // surviving sample still contributes (no single sample can seize the lock).
    const w = 1 / (Math.max(0, s.rtt) + 0.5)
    weightSum += w
    offsetSum += s.offset * w
    rttSum += s.rtt * w
  }

  return {
    offset: offsetSum / weightSum,
    rtt: rttSum / weightSum,
    kept: chosen.length,
  }
}

/** Sliding-window clock filter with trimmed RTT outlier rejection. */
export class ClockFilter {
  private samples: ClockSample[] = []
  private smoothed: number | null = null
  private snapshot: ClockFilterSnapshot

  readonly windowSize: number
  readonly alpha: number

  constructor(windowSize = DEFAULT_WINDOW_SIZE, alpha = EMA_ALPHA) {
    this.windowSize = windowSize
    this.alpha = alpha
    this.snapshot = {
      offsetMs: 0,
      accuracyMs: 999,
      rttMs: 0,
      samples: 0,
      windowSize,
      kept: 0,
    }
  }

  add(sample: ClockSample): ClockFilterSnapshot {
    this.samples.push(sample)
    if (this.samples.length > this.windowSize) {
      this.samples = this.samples.slice(-this.windowSize)
    }

    const stats = weightedStats(this.samples)
    if (this.smoothed === null) {
      this.smoothed = stats.offset
    } else {
      this.smoothed = this.smoothed + this.alpha * (stats.offset - this.smoothed)
    }

    this.snapshot = {
      offsetMs: this.smoothed,
      accuracyMs: Math.max(MIN_ACCURACY_MS, stats.rtt / 2),
      rttMs: stats.rtt,
      samples: this.samples.length,
      windowSize: this.windowSize,
      kept: stats.kept,
    }
    return this.snapshot
  }

  reset(): void {
    this.samples = []
    this.smoothed = null
    this.snapshot = {
      offsetMs: 0,
      accuracyMs: 999,
      rttMs: 0,
      samples: 0,
      windowSize: this.windowSize,
      kept: 0,
    }
  }

  get hasLock(): boolean {
    return this.samples.length > 0 && this.smoothed !== null
  }

  getOffsetMs(): number {
    return this.snapshot.offsetMs
  }

  getAccuracyMs(): number {
    return this.snapshot.accuracyMs
  }

  getRttMs(): number {
    return this.snapshot.rttMs
  }

  get sampleCount(): number {
    return this.samples.length
  }

  getSnapshot(): ClockFilterSnapshot {
    return { ...this.snapshot }
  }
}

export interface ClockSyncOptions {
  sendPing: (payload: SyncPingPayload) => void
  now?: () => number
  initialBurst?: number
  burstSpacingMs?: number
  resyncIntervalMs?: number
  resyncBurst?: number
  onUpdate?: (snapshot: ClockFilterSnapshot) => void
}

/**
 * Guest-side clock client. Owns ping cadence, nonce validation and filter.
 * The integration layer only wires `sendPing` and calls `handlePong`.
 */
export class ClockSyncClient {
  private readonly filter = new ClockFilter()
  private readonly pending = new Map<string, number>()
  private readonly now: () => number
  private readonly opts: Required<Omit<ClockSyncOptions, 'onUpdate'>> & {
    onUpdate?: (snapshot: ClockFilterSnapshot) => void
  }
  private burstTimer: ReturnType<typeof setTimeout> | null = null
  private resyncTimer: ReturnType<typeof setInterval> | null = null
  private nonceCounter = 0
  private started = false

  constructor(options: ClockSyncOptions) {
    this.now = options.now ?? (() => performance.now())
    this.opts = {
      sendPing: options.sendPing,
      now: this.now,
      initialBurst: options.initialBurst ?? 6,
      burstSpacingMs: options.burstSpacingMs ?? 150,
      resyncIntervalMs: options.resyncIntervalMs ?? 5_000,
      resyncBurst: options.resyncBurst ?? 3,
      onUpdate: options.onUpdate,
    }
  }

  start(): void {
    if (this.started) return
    this.started = true
    this.emitBurst(this.opts.initialBurst, this.opts.burstSpacingMs)
    this.resyncTimer = setInterval(() => {
      this.emitBurst(this.opts.resyncBurst, 250)
    }, this.opts.resyncIntervalMs)
  }

  stop(): void {
    this.started = false
    if (this.resyncTimer !== null) clearInterval(this.resyncTimer)
    if (this.burstTimer !== null) clearTimeout(this.burstTimer)
    this.resyncTimer = null
    this.burstTimer = null
    this.pending.clear()
  }

  /** Fire an immediate sample (also used by tests and a manual re-lock control). */
  pingNow(): void {
    if (!this.started) return
    this.sendPing()
  }

  reset(): void {
    this.filter.reset()
    this.pending.clear()
  }

  private emitBurst(count: number, spacingMs: number): void {
    for (let i = 0; i < count; i++) {
      const delay = i * spacingMs
      if (delay === 0) {
        this.sendPing()
      } else {
        // Each burst uses independent timers so a resync can overlap cleanly.
        const timer = setTimeout(() => this.sendPing(), delay)
        // Track only the latest chain for stop(); sendPing itself is idempotent.
        if (this.burstTimer !== null) clearTimeout(this.burstTimer)
        this.burstTimer = timer
      }
    }
  }

  private sendPing(): void {
    if (!this.started) return
    const nonce = `${this.now().toFixed(3)}:${++this.nonceCounter}`
    const t0 = this.now()
    this.pending.set(nonce, t0)
    if (this.pending.size > 64) {
      const oldest = this.pending.keys().next().value
      if (typeof oldest === 'string') this.pending.delete(oldest)
    }
    this.opts.sendPing({ nonce, t0 })
  }

  handlePong(payload: SyncPongPayload): ClockFilterSnapshot | null {
    const sentAt = this.pending.get(payload.nonce)
    if (sentAt === undefined) return null
    this.pending.delete(payload.nonce)
    const t3 = this.now()
    const sample = computeClockSample(payload.t0, payload.t1, payload.t2, t3)
    if (!sample) return null
    const snapshot = this.filter.add(sample)
    this.opts.onUpdate?.(snapshot)
    return snapshot
  }

  getSyncedTimeMs(): number {
    return this.now() + this.filter.getOffsetMs()
  }

  getOffsetMs(): number {
    return this.filter.getOffsetMs()
  }

  getAccuracyMs(): number {
    return this.filter.getAccuracyMs()
  }

  /** Spec alias: live one-way error bound in milliseconds. */
  getSyncAccuracyMs(): number {
    return this.filter.getAccuracyMs()
  }

  getRttMs(): number {
    return this.filter.getRttMs()
  }

  get hasLock(): boolean {
    return this.filter.hasLock
  }

  getSnapshot(): ClockFilterSnapshot {
    return this.filter.getSnapshot()
  }
}

/** Host-side responder: t1 is receipt, t2 is immediately before send. */
export function createPong(
  ping: SyncPingPayload,
  now: () => number = () => performance.now(),
): SyncPongPayload {
  const t1 = now()
  const t2 = now()
  return { nonce: ping.nonce, t0: ping.t0, t1, t2 }
}
