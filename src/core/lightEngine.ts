import { clamp, computeLightFrame, rgbToCss } from './showMath'
import type { LightFrame } from './showMath'
import type { LightMode, ShowState, Zone } from './types'

export type TorchState = 'off' | 'on' | 'fallback' | 'pending'

export interface LightEngineState {
  mode: LightMode
  color: string
  glow: string
  phase: number
  intensity: number
  flash: boolean
  torch: TorchState
  seatIndex: number
  seatCount: number
  bass: number
}

export interface LightEngineCallbacks {
  getSyncedTimeMs: () => number
  getShow: () => ShowState
  getPlacement: () => { seatIndex: number; seatCount: number; zone: Zone }
  getBass: () => number
  onFrame?: (state: LightEngineState) => void
  onTorchChange?: (torch: TorchState) => void
}

const OFF_COLOR = '#07080D'
const FRAME_CALLBACK_INTERVAL_MS = 100
const INTENSITY_EASE = 0.25

interface TorchCapabilities {
  torch?: boolean
}

interface TorchConstraintSet extends MediaTrackConstraintSet {
  torch?: boolean
}

function nonNegative(value: number): number {
  return Number.isFinite(value) ? Math.max(0, value) : 0
}

function stopMediaStream(stream: MediaStream): void {
  let tracks: MediaStreamTrack[]
  try {
    tracks = stream.getTracks()
  } catch {
    return
  }
  for (const track of tracks) {
    try {
      track.stop()
    } catch {
      // A track can already be ended; stopping it again is harmless.
    }
  }
}

function releaseSentinel(sentinel: WakeLockSentinel): Promise<void> {
  if (sentinel.released) return Promise.resolve()
  try {
    return sentinel.release().catch(() => {
      // The browser may have released the lock between the check and the call.
    })
  } catch {
    return Promise.resolve()
  }
}

/**
 * Full-screen guest light renderer.
 *
 * Every visual is a pure function of the synchronized clock: the engine only
 * pushes the resulting color/phase into the DOM. No host pixel data is needed.
 */
export class LightEngine {
  private readonly callbacks: LightEngineCallbacks

  private target: HTMLElement | null = null
  private mounted = false
  private disposed = false
  private rafId: number | null = null

  private state: LightEngineState = {
    mode: 'idle',
    color: OFF_COLOR,
    glow: OFF_COLOR,
    phase: 0,
    intensity: 0,
    flash: false,
    torch: 'off',
    seatIndex: 0,
    seatCount: 0,
    bass: 0,
  }

  private smoothedIntensity = 0
  private hasRendered = false
  private lastFrameCallbackAt = Number.NEGATIVE_INFINITY
  private frameErrorLogged = false

  // Cached DOM writes: comparing before touching style/attributes avoids
  // layout/paint churn on every one of the 60 frames per second.
  private appliedBackgroundColor: string | null = null
  private appliedBackgroundImage: string | null = null
  private appliedCssColor: string | null = null
  private appliedCssGlow: string | null = null
  private appliedCssIntensity: string | null = null
  private appliedCssPhase: string | null = null
  private readonly appliedAttrs = new Map<string, string>()

  // Torch lifecycle. Each attempt gets a generation; mode changes and
  // unmounts invalidate it so a late getUserMedia promise cannot turn the
  // torch on after the show moved on.
  private torchStream: MediaStream | null = null
  private torchGeneration = 0
  private torchModeEngaged = false

  private wakeLockSentinel: WakeLockSentinel | null = null
  private wakeLockWanted = false
  private wakeLockGeneration = 0
  private wakeLockPending: Promise<boolean> | null = null
  private wakeLockPendingGeneration = -1

  private readonly handleVisibilityChange = (): void => {
    if (typeof document === 'undefined') return
    if (document.visibilityState !== 'visible') return
    if (!this.wakeLockWanted || this.disposed || this.wakeLockActive) return
    void this.acquireWakeLock()
  }

  private readonly frame = (): void => {
    this.rafId = null
    if (!this.mounted) return
    try {
      this.renderFrame()
    } catch (error) {
      this.reportFrameError(error)
    }
    if (this.mounted) this.scheduleFrame()
  }

  constructor(callbacks: LightEngineCallbacks) {
    this.callbacks = callbacks
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.handleVisibilityChange)
    }
  }

  mount(target: HTMLElement): void {
    if (this.disposed) return
    if (this.target !== null) this.unmount()

    this.target = target
    this.mounted = true
    this.smoothedIntensity = 0
    this.hasRendered = false
    this.lastFrameCallbackAt = Number.NEGATIVE_INFINITY
    this.resetAppliedStyles()

    // Paint once synchronously so the stage is correct before the first rAF,
    // then keep exactly one animation loop alive.
    try {
      this.renderFrame()
    } catch (error) {
      this.reportFrameError(error)
    }
    this.scheduleFrame()
  }

  unmount(): void {
    this.mounted = false
    this.cancelFrame()
    // Keep the last styles in place (the page can fade the stage out), but a
    // camera torch must never stay on after the engine is detached.
    this.stopTorch()
    this.target = null
  }

  getState(): LightEngineState {
    return { ...this.state }
  }

  async enableWakeLock(): Promise<boolean> {
    if (this.disposed) return false
    this.wakeLockWanted = true

    if (this.wakeLockSentinel?.released) this.wakeLockSentinel = null
    if (this.wakeLockActive) return true

    const pending = this.wakeLockPending
    if (pending) {
      const pendingGeneration = this.wakeLockPendingGeneration
      const acquired = await pending
      if (this.wakeLockPending === pending) {
        this.wakeLockPending = null
        this.wakeLockPendingGeneration = -1
      }

      if (this.wakeLockActive) return true
      if (this.disposed || !this.wakeLockWanted) return false
      // A release can land while a request is in flight. In that case the
      // stale request resolves false and intentionally releases its sentinel;
      // a fresh request is needed to honour this enable call.
      if (pendingGeneration === this.wakeLockGeneration && !acquired) return false
    }

    return this.acquireWakeLock()
  }

  async releaseWakeLock(): Promise<void> {
    this.wakeLockWanted = false
    this.wakeLockGeneration += 1

    const sentinel = this.wakeLockSentinel
    this.wakeLockSentinel = null
    if (sentinel) await releaseSentinel(sentinel)
  }

  get wakeLockActive(): boolean {
    return this.wakeLockSentinel !== null && !this.wakeLockSentinel.released
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true

    this.unmount()
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.handleVisibilityChange)
    }
    void this.releaseWakeLock().catch(() => {
      // releaseWakeLock is already failure-tolerant; never surface a teardown
      // rejection to the page.
    })
  }

  /* ─────────────────────────────  Render loop  ───────────────────────────── */

  private scheduleFrame(): void {
    if (!this.mounted || this.rafId !== null) return
    this.rafId = requestAnimationFrame(this.frame)
  }

  private cancelFrame(): void {
    if (this.rafId === null) return
    cancelAnimationFrame(this.rafId)
    this.rafId = null
  }

  private renderFrame(): void {
    const target = this.target
    if (!target) return

    const show = this.callbacks.getShow()
    const placement = this.callbacks.getPlacement()
    const rawNow = this.callbacks.getSyncedTimeMs()

    // Audio is an enhancement: a locked or broken analyser must never stop the
    // synchronized light stage from updating.
    let rawBass = 0
    try {
      rawBass = this.callbacks.getBass()
    } catch (error) {
      this.reportFrameError(error)
    }

    const nowMs = Number.isFinite(rawNow) ? rawNow : performance.now()
    const bass = Number.isFinite(rawBass) ? clamp(rawBass, 0, 1) : 0
    const seatIndex = nonNegative(placement.seatIndex)
    const seatCount = nonNegative(placement.seatCount)

    // Observe the mode before painting so entering/leaving torch starts or
    // stops hardware in the same frame the attributes change.
    this.syncTorchMode(show.lightMode)

    const frame = computeLightFrame({
      mode: show.lightMode,
      nowMs,
      startAtMs: show.startAtMs,
      bpm: show.bpm,
      seatIndex,
      seatCount,
      palette: show.palette,
      bass,
      playing: show.playing,
    })

    this.state = {
      mode: show.lightMode,
      color: frame.color,
      glow: frame.glow,
      phase: frame.phase,
      intensity: frame.intensity,
      flash: frame.flash,
      torch: this.state.torch,
      seatIndex,
      seatCount,
      bass,
    }

    this.applyFrame(target, frame)
    this.emitFrame()
  }

  private applyFrame(target: HTMLElement, frame: LightFrame): void {
    const targetIntensity = Number.isFinite(frame.intensity)
      ? clamp(frame.intensity, 0, 1.2)
      : 0

    if (this.hasRendered) {
      this.smoothedIntensity +=
        (targetIntensity - this.smoothedIntensity) * INTENSITY_EASE
    } else {
      this.smoothedIntensity = targetIntensity
      this.hasRendered = true
    }

    // Smooth only the *visual* glow alpha. The deterministic frame values in
    // the state/attributes stay exact, so phones never drift apart.
    const visual = clamp(this.smoothedIntensity, 0, 1)
    const glowAlpha = visual * 0.8
    const coreAlpha = visual * 0.55
    const backgroundImage =
      `radial-gradient(circle at 50% 45%, ${rgbToCss(frame.glow, glowAlpha)} 0%, ` +
      `${rgbToCss(frame.color, coreAlpha)} 42%, ${rgbToCss(frame.color, 0)} 78%)`

    this.applyStyle(target, 'backgroundColor', frame.color)
    this.applyStyle(target, 'backgroundImage', backgroundImage)

    this.applyCssProperty(target, '--light-color', frame.color)
    this.applyCssProperty(target, '--light-glow', frame.glow)
    this.applyCssProperty(target, '--light-intensity', frame.intensity.toFixed(3))
    this.applyCssProperty(target, '--light-phase', frame.phase.toFixed(4))

    this.setData(target, 'light-mode', this.state.mode)
    this.setData(target, 'color', frame.color)
    this.setData(target, 'glow', frame.glow)
    this.setData(target, 'phase', frame.phase.toFixed(4))
    this.setData(target, 'intensity', frame.intensity.toFixed(3))
    this.setData(target, 'flash', frame.flash ? 'true' : 'false')
    this.setData(target, 'seat-index', String(this.state.seatIndex))
    this.setData(target, 'seat-count', String(this.state.seatCount))
    this.setData(target, 'torch', this.state.torch)
  }

  private emitFrame(): void {
    const now = performance.now()
    if (now - this.lastFrameCallbackAt < FRAME_CALLBACK_INTERVAL_MS) return
    this.lastFrameCallbackAt = now

    const onFrame = this.callbacks.onFrame
    if (!onFrame) return
    try {
      onFrame({ ...this.state })
    } catch (error) {
      this.reportFrameError(error)
    }
  }

  private applyStyle(
    target: HTMLElement,
    property: 'backgroundColor' | 'backgroundImage',
    value: string,
  ): void {
    const previous =
      property === 'backgroundColor'
        ? this.appliedBackgroundColor
        : this.appliedBackgroundImage
    if (previous === value) return

    target.style[property] = value
    if (property === 'backgroundColor') {
      this.appliedBackgroundColor = value
    } else {
      this.appliedBackgroundImage = value
    }
  }

  private applyCssProperty(
    target: HTMLElement,
    property: '--light-color' | '--light-glow' | '--light-intensity' | '--light-phase',
    value: string,
  ): void {
    let previous: string | null
    switch (property) {
      case '--light-color':
        previous = this.appliedCssColor
        break
      case '--light-glow':
        previous = this.appliedCssGlow
        break
      case '--light-intensity':
        previous = this.appliedCssIntensity
        break
      case '--light-phase':
        previous = this.appliedCssPhase
        break
    }
    if (previous === value) return

    target.style.setProperty(property, value)
    switch (property) {
      case '--light-color':
        this.appliedCssColor = value
        break
      case '--light-glow':
        this.appliedCssGlow = value
        break
      case '--light-intensity':
        this.appliedCssIntensity = value
        break
      case '--light-phase':
        this.appliedCssPhase = value
        break
    }
  }

  private setData(target: HTMLElement, name: string, value: string): void {
    if (this.appliedAttrs.get(name) === value) return
    target.setAttribute(`data-${name}`, value)
    this.appliedAttrs.set(name, value)
  }

  private resetAppliedStyles(): void {
    this.appliedBackgroundColor = null
    this.appliedBackgroundImage = null
    this.appliedCssColor = null
    this.appliedCssGlow = null
    this.appliedCssIntensity = null
    this.appliedCssPhase = null
    this.appliedAttrs.clear()
  }

  private reportFrameError(error: unknown): void {
    if (this.frameErrorLogged) return
    this.frameErrorLogged = true
    console.error('[CrowdSync] light engine frame failed', error)
  }

  /* ─────────────────────────────  Torch  ───────────────────────────── */

  private syncTorchMode(mode: LightMode): void {
    if (mode === 'torch') {
      if (this.torchModeEngaged) return
      this.torchModeEngaged = true
      this.beginTorchAttempt()
      return
    }

    if (this.torchModeEngaged) this.stopTorch()
  }

  private beginTorchAttempt(): void {
    const generation = ++this.torchGeneration
    this.setTorch('pending')
    if (!this.isActiveTorchAttempt(generation)) return

    void this.requestTorch(generation).catch(() => {
      // requestTorch handles expected camera/torch failures itself; this is
      // only a final guard against a hostile MediaStream implementation.
      this.failTorch(generation)
    })
  }

  private async requestTorch(generation: number): Promise<void> {
    if (!this.isActiveTorchAttempt(generation)) return

    let stream: MediaStream | null = null

    try {
      if (typeof navigator === 'undefined') {
        this.failTorch(generation)
        return
      }

      const mediaDevices = navigator.mediaDevices
      if (!mediaDevices || typeof mediaDevices.getUserMedia !== 'function') {
        this.failTorch(generation)
        return
      }

      stream = await mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
      })

      if (!this.isActiveTorchAttempt(generation)) {
        stopMediaStream(stream)
        return
      }

      // Publish the stream before the async capability/constraint work so a
      // mode change or unmount can stop the camera immediately, even while
      // applyConstraints() is still in flight.
      this.torchStream = stream

      const track = stream.getVideoTracks()[0]
      if (!track) {
        this.clearTorchStream(stream)
        this.failTorch(generation)
        return
      }

      if (typeof track.getCapabilities === 'function') {
        const capabilities = track.getCapabilities() as
          | (MediaTrackCapabilities & TorchCapabilities)
          | undefined
        // If the browser advertises the capability table but not torch, there
        // is no point waiting for an applyConstraints rejection.
        if (capabilities && capabilities.torch !== true) {
          this.clearTorchStream(stream)
          this.failTorch(generation)
          return
        }
      }

      const torchConstraints: MediaTrackConstraints = {
        advanced: [{ torch: true } as TorchConstraintSet],
      }
      await track.applyConstraints(torchConstraints)

      if (!this.isActiveTorchAttempt(generation)) {
        this.clearTorchStream(stream)
        return
      }

      this.setTorch('on')
    } catch {
      if (stream) this.clearTorchStream(stream)
      this.failTorch(generation)
    }
  }

  private clearTorchStream(stream: MediaStream): void {
    stopMediaStream(stream)
    if (this.torchStream === stream) this.torchStream = null
  }

  private isActiveTorchAttempt(generation: number): boolean {
    return (
      generation === this.torchGeneration &&
      this.torchModeEngaged &&
      !this.disposed &&
      this.mounted &&
      this.target !== null
    )
  }

  private failTorch(generation: number): void {
    if (!this.isActiveTorchAttempt(generation)) return
    this.setTorch('fallback')
  }

  private stopTorch(): void {
    // Invalidate any getUserMedia/applyConstraints promise still in flight.
    this.torchGeneration += 1
    this.torchModeEngaged = false

    const stream = this.torchStream
    this.torchStream = null
    if (stream) stopMediaStream(stream)

    this.setTorch('off')
  }

  private setTorch(next: TorchState): void {
    if (this.state.torch === next) return
    this.state = { ...this.state, torch: next }

    const target = this.target
    if (target) this.setData(target, 'torch', next)

    const onTorchChange = this.callbacks.onTorchChange
    if (!onTorchChange) return
    try {
      onTorchChange(next)
    } catch (error) {
      this.reportFrameError(error)
    }
  }

  /* ─────────────────────────────  Wake lock  ───────────────────────────── */

  private acquireWakeLock(): Promise<boolean> {
    if (this.wakeLockPending) return this.wakeLockPending

    const generation = this.wakeLockGeneration
    const pending = this.requestWakeLock(generation)
    this.wakeLockPending = pending
    this.wakeLockPendingGeneration = generation
    void pending.then(
      () => {
        if (this.wakeLockPending === pending) {
          this.wakeLockPending = null
          this.wakeLockPendingGeneration = -1
        }
      },
      () => {
        if (this.wakeLockPending === pending) {
          this.wakeLockPending = null
          this.wakeLockPendingGeneration = -1
        }
      },
    )
    return pending
  }

  private async requestWakeLock(generation: number): Promise<boolean> {
    try {
      if (typeof navigator === 'undefined' || !navigator.wakeLock) return false
      if (typeof navigator.wakeLock.request !== 'function') return false
      const sentinel = await navigator.wakeLock.request('screen')

      if (
        generation !== this.wakeLockGeneration ||
        !this.wakeLockWanted ||
        this.disposed
      ) {
        await releaseSentinel(sentinel)
        return false
      }

      this.wakeLockSentinel = sentinel
      try {
        sentinel.addEventListener('release', () => {
          if (this.wakeLockSentinel === sentinel) this.wakeLockSentinel = null
        })
      } catch {
        await releaseSentinel(sentinel)
        this.wakeLockSentinel = null
        return false
      }
      return true
    } catch {
      // Unsupported (iOS), hidden document, low battery, permission policy...
      // Wake lock is a progressive enhancement and must never break the show.
      return false
    }
  }
}
