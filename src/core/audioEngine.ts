import type { ShowState, Zone } from './types'

/**
 * CrowdSync local audio engine.
 *
 * Every node renders the same deterministic synth against the shared absolute
 * wall-clock grid (`show.startAtMs`). A 25 ms lookahead timer only places notes
 * on the WebAudio timeline; once scheduled, the audio hardware clock owns the
 * timing so UI jank cannot move a beat.
 */

export type AudioContextStateLabel = 'uninitialized' | AudioContextState

export interface AudioStatus {
  contextState: AudioContextStateLabel
  unlocked: boolean
  playing: boolean
  bufferReady: boolean
  trackId: string | null
  lastStartAtMs: number
  lastLocalLeadMs: number
}

export interface SynthPreset {
  id: string
  name: string
  bpm: number
  description: string
}

export const SYNTH_PRESETS: readonly SynthPreset[] = [
  {
    id: 'neon-128',
    name: 'Neon Pulse',
    bpm: 128,
    description: 'A-minor four-on-the-floor with a saw sub and triangle arp.',
  },
  {
    id: 'violet-124',
    name: 'Violet Drive',
    bpm: 124,
    description: 'Slower, deeper sub-bass with sparse upper-register plucks.',
  },
  {
    id: 'acid-136',
    name: 'Acid Circuit',
    bpm: 136,
    description: 'Faster arpeggio, tighter kick and brighter offbeat hats.',
  },
]

export interface AudioEngineCallbacks {
  getSyncedTimeMs: () => number
  onStatus?: (status: AudioStatus) => void
  onSchedule?: (info: { startAtMs: number; localLeadMs: number; trackId: string }) => void
}

/* ─────────────────────────────  Constants  ───────────────────────────── */

const SCHEDULER_INTERVAL_MS = 25
const LOOKAHEAD_MS = 250
const MASTER_HEADROOM = 0.55
const SWEEP_SECONDS = 7
const STEP_PATTERN = 32 // two bars of 16th notes
const ARP_BASE_MIDI = 57 // A3
const ARP_SEMITONES: readonly number[] = [0, 3, 7, 10] // A, C, E, G
const ARP_SEQUENCE: readonly number[] = [
  0, 1, 2, 3, 2, 1, 2, 3,
  0, 2, 1, 3, 2, 3, 1, 2,
  0, 1, 2, 3, 3, 2, 1, 2,
  0, 1, 2, 3, 2, 1, 0, 2,
]
const ARP_OCTAVE_STEPS: readonly number[] = [10, 14, 23, 29]
const BASS_ROOTS_MIDI: readonly number[] = [33, 33, 36, 31, 29, 29, 36, 31] // A1 A1 C2 G1 F1 F1 C2 G1

/* ─────────────────────────────  Helpers  ───────────────────────────── */

interface Voice {
  source: AudioScheduledSourceNode
  nodes: AudioNode[]
}

interface AudioContextScope {
  AudioContext?: typeof AudioContext
  webkitAudioContext?: typeof AudioContext
  OfflineAudioContext?: typeof OfflineAudioContext
  webkitOfflineAudioContext?: typeof OfflineAudioContext
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

function safeBpm(bpm: number): number {
  return clamp(Number.isFinite(bpm) ? bpm : 128, 30, 300)
}

function midiToHz(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12)
}

function getAudioContextConstructor(): typeof AudioContext | null {
  const scope = globalThis as unknown as AudioContextScope
  const ctor = scope.AudioContext ?? scope.webkitAudioContext
  return typeof ctor === 'function' ? ctor : null
}

function getOfflineAudioContextConstructor(): typeof OfflineAudioContext | null {
  const scope = globalThis as unknown as AudioContextScope
  const ctor = scope.OfflineAudioContext ?? scope.webkitOfflineAudioContext
  return typeof ctor === 'function' ? ctor : null
}

/** Deterministic white noise so every phone's hats have the same texture. */
function makeNoiseBuffer(ctx: BaseAudioContext, seconds: number): AudioBuffer {
  const length = Math.max(1, Math.floor(ctx.sampleRate * seconds))
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate)
  const data = buffer.getChannelData(0)
  let seed = 0x1a2b3c4d
  for (let i = 0; i < length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    data[i] = (seed / 4294967296) * 2 - 1
  }
  return buffer
}

/* ─────────────────────────────  Engine  ───────────────────────────── */

export class AudioEngine {
  private readonly callbacks: AudioEngineCallbacks

  private ctx: AudioContext | null = null
  private masterGain: GainNode | null = null
  private analyser: AnalyserNode | null = null
  private routeNodes: AudioNode[] = []
  private noiseBuffer: AudioBuffer | null = null
  private freqData: Uint8Array<ArrayBuffer> | null = null
  private spectrumData: Uint8Array<ArrayBuffer> | null = null

  private zone: Zone = 'ALL'
  private seatIndex = 0

  private show: ShowState | null = null
  private appliedKey = ''
  private unlocked = false
  private disposed = false
  private playing = false

  private activeKind: 'synth' | 'upload' | null = null
  private activeUpload: AudioBufferSourceNode | null = null
  private readonly buffers = new Map<string, AudioBuffer>()

  private lastStartAtMs = 0
  private lastLocalLeadMs = 0

  private timer: ReturnType<typeof setInterval> | null = null
  private generation = 0
  private nextStep = 0
  private synthOriginMs = 0
  private synthStepMs = 0
  private readonly voices = new Set<Voice>()

  private sweepSource: OscillatorNode | null = null
  private sweepGain: GainNode | null = null
  private sweepActive = false

  private bassEnergy = 0
  private lastBassAt = 0

  constructor(callbacks: AudioEngineCallbacks) {
    this.callbacks = callbacks
  }

  get status(): AudioStatus {
    const ctx = this.ctx
    const show = this.show
    const running = ctx !== null && ctx.state === 'running'
    let bufferReady = false
    if (show) {
      bufferReady = show.track.kind === 'synth' || this.buffers.has(show.track.id)
    }
    return {
      contextState: ctx ? ctx.state : 'uninitialized',
      unlocked: this.unlocked,
      playing: this.playing && running,
      bufferReady,
      trackId: show ? show.track.id : null,
      lastStartAtMs: this.lastStartAtMs,
      lastLocalLeadMs: this.lastLocalLeadMs,
    }
  }

  async unlock(): Promise<boolean> {
    if (this.disposed) return false

    if (!this.ctx && !this.createContext()) {
      this.unlocked = false
      this.emitStatus()
      return false
    }

    const ctx = this.ctx
    if (!ctx) return false

    try {
      await ctx.resume()
    } catch {
      this.unlocked = false
      this.emitStatus()
      return false
    }

    if (this.disposed) return false
    this.unlocked = ctx.state === 'running'
    if (this.unlocked && this.show) this.applyShow(this.show)
    this.emitStatus()
    return this.unlocked
  }

  handleShow(show: ShowState): void {
    if (this.disposed) return
    this.show = show
    if (!this.ctx || !this.unlocked || this.ctx.state !== 'running') {
      // Still locked: keep the latest snapshot and apply it after unlock().
      this.emitStatus()
      return
    }
    this.applyShow(show)
  }

  async loadTrack(
    trackId: string,
    data: ArrayBuffer,
    _meta?: { name?: string; mime?: string },
  ): Promise<{ durationMs: number } | null> {
    if (this.disposed || trackId.length === 0 || data.byteLength === 0) return null

    const existing = this.buffers.get(trackId)
    if (existing) {
      this.tryStartDecodedTrack(trackId)
      this.emitStatus()
      return { durationMs: Math.round(existing.duration * 1000) }
    }

    const ctx = this.ctx
    const decodeContext: BaseAudioContext | null =
      ctx && ctx.state !== 'closed' ? ctx : this.createOfflineDecodeContext()
    if (!decodeContext) return null

    let decoded: AudioBuffer
    try {
      decoded = await new Promise<AudioBuffer>((resolve, reject) => {
        // decodeAudioData detaches its input buffer; always hand it a copy.
        const copy = data.slice(0)
        const result = decodeContext.decodeAudioData(
          copy,
          (buffer) => resolve(buffer),
          (error: DOMException) => reject(error),
        )
        // Some environments only settle the returned promise, others only
        // invoke the callbacks. Support both; Promise settlement is idempotent.
        if (result && typeof result.then === 'function') {
          void result.then(resolve, reject)
        }
      })
    } catch {
      return null
    }

    if (this.disposed) return null
    if (!Number.isFinite(decoded.duration) || decoded.duration <= 0) return null

    this.buffers.set(trackId, decoded)
    this.tryStartDecodedTrack(trackId)
    this.emitStatus()
    return { durationMs: Math.round(decoded.duration * 1000) }
  }

  hasTrack(trackId: string): boolean {
    return this.buffers.has(trackId)
  }

  getBassEnergy(): number {
    const ctx = this.ctx
    const analyser = this.analyser
    if (!ctx || !analyser || ctx.state !== 'running' || (!this.playing && !this.sweepActive)) {
      this.bassEnergy = 0
      this.lastBassAt = 0
      return 0
    }

    const data = this.freqData ?? (this.freqData = new Uint8Array(analyser.frequencyBinCount))
    analyser.getByteFrequencyData(data)

    const binHz = ctx.sampleRate / analyser.fftSize
    const lowBin = Math.max(1, Math.floor(20 / binHz))
    const highBin = Math.min(data.length - 1, Math.ceil(250 / binHz))
    const count = Math.max(1, highBin - lowBin + 1)
    let sum = 0
    let peak = 0
    for (let i = lowBin; i <= highBin; i++) {
      const value = data[i] ?? 0
      sum += value
      if (value > peak) peak = value
    }

    const mean = sum / (count * 255)
    const peakNorm = peak / 255
    const raw = clamp(peakNorm * 0.7 + mean * 1.8, 0, 1)

    const now = performance.now()
    const dt = this.lastBassAt > 0 ? clamp((now - this.lastBassAt) / 1000, 0.001, 0.1) : 0.016
    // Fast attack for kicks, slower release so the lights breathe.
    const rate = raw > this.bassEnergy ? 28 : 7
    const coefficient = 1 - Math.exp(-rate * dt)
    this.bassEnergy += (raw - this.bassEnergy) * coefficient
    this.lastBassAt = now
    return clamp(this.bassEnergy, 0, 1)
  }

  /**
   * Raw FFT magnitudes for the host console analyser (0..255 per bin).
   * Returns null while the context is locked or no audio is playing.
   */
  getSpectrumData(): Uint8Array<ArrayBuffer> | null {
    const ctx = this.ctx
    const analyser = this.analyser
    if (!ctx || !analyser || ctx.state !== 'running' || (!this.playing && !this.sweepActive)) {
      return null
    }
    const data = this.spectrumData ?? (this.spectrumData = new Uint8Array(analyser.frequencyBinCount))
    analyser.getByteFrequencyData(data)
    return data
  }

  setSpatial(zone: Zone, seatIndex: number): void {
    if (this.disposed) return
    const nextSeat = Math.max(0, Math.floor(Number.isFinite(seatIndex) ? seatIndex : 0))
    if (this.zone === zone && this.seatIndex === nextSeat) return
    this.zone = zone
    this.seatIndex = nextSeat
    if (this.ctx && this.analyser) this.rebuildRouting()
  }

  triggerSweepTest(): void {
    if (this.disposed || !this.unlocked) return
    const ctx = this.ctx
    const master = this.masterGain
    if (!ctx || !master || ctx.state !== 'running') return

    this.stopSweep()

    const start = ctx.currentTime
    const end = start + SWEEP_SECONDS
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()

    osc.type = 'sine'
    osc.frequency.setValueAtTime(80, start)
    // Exponential frequency ramp = constant octaves per second (log sweep).
    osc.frequency.exponentialRampToValueAtTime(12_000, end)

    gain.gain.setValueAtTime(0.0001, start)
    gain.gain.exponentialRampToValueAtTime(0.16, start + 0.2)
    gain.gain.setValueAtTime(0.16, end - 0.8)
    gain.gain.exponentialRampToValueAtTime(0.0001, end)

    osc.connect(gain)
    gain.connect(master)

    const cleanup = (): void => {
      if (this.sweepSource !== osc) return
      this.sweepSource = null
      this.sweepGain = null
      this.sweepActive = false
      try {
        osc.disconnect()
      } catch {
        // Already disconnected.
      }
      try {
        gain.disconnect()
      } catch {
        // Already disconnected.
      }
    }

    this.sweepSource = osc
    this.sweepGain = gain
    this.sweepActive = true
    osc.onended = cleanup

    try {
      osc.start(start)
      osc.stop(end + 0.05)
    } catch {
      osc.onended = null
      this.sweepSource = null
      this.sweepGain = null
      this.sweepActive = false
      try {
        osc.disconnect()
      } catch {
        // Already disconnected.
      }
      try {
        gain.disconnect()
      } catch {
        // Already disconnected.
      }
    }
  }

  stop(): void {
    if (this.disposed) return
    this.haltPlayback()
    this.emitStatus()
  }

  dispose(): void {
    if (this.disposed) return
    this.haltPlayback()
    this.disposed = true

    const ctx = this.ctx
    this.ctx = null
    if (ctx) {
      try {
        ctx.removeEventListener('statechange', this.onContextStateChange)
      } catch {
        // Listener may already be gone.
      }
      try {
        void ctx.close().catch(() => undefined)
      } catch {
        // Context already closed.
      }
    }

    this.resetGraphRefs()
    this.buffers.clear()
    this.show = null
    this.appliedKey = ''
    this.unlocked = false
    this.playing = false
    this.activeKind = null
    this.lastStartAtMs = 0
    this.lastLocalLeadMs = 0
    this.bassEnergy = 0
    this.lastBassAt = 0
  }

  /* ─────────────────────────────  Show application  ───────────────────────────── */

  /** Audio-relevant identity of a show. Light-only revisions keep this equal. */
  private showKey(show: ShowState): string {
    return [
      show.playing ? '1' : '0',
      show.track.kind,
      show.track.id,
      String(show.bpm),
      String(show.startAtMs),
    ].join('|')
  }

  private applyShow(show: ShowState): void {
    if (this.disposed || !this.unlocked) return
    const ctx = this.ctx
    if (!ctx || ctx.state !== 'running') return

    const key = this.showKey(show)
    if (key === this.appliedKey) return

    this.haltPlayback()
    this.appliedKey = key

    if (!show.playing) {
      this.emitStatus()
      return
    }

    if (show.track.kind === 'upload') {
      const buffer = this.buffers.get(show.track.id)
      if (!buffer) {
        // Stay pending: loadTrack() will start it at the correct offset later.
        this.playing = false
        this.emitStatus()
        return
      }
      this.startUpload(show, buffer)
      return
    }

    this.startSynth(show)
  }

  private tryStartDecodedTrack(trackId: string): void {
    if (this.disposed || !this.unlocked) return
    const ctx = this.ctx
    const show = this.show
    if (!ctx || !show || ctx.state !== 'running') return
    if (!show.playing || show.track.kind !== 'upload' || show.track.id !== trackId) return
    if (this.activeKind === 'upload' && this.playing) return

    const buffer = this.buffers.get(trackId)
    if (!buffer) return

    this.haltPlayback()
    this.appliedKey = this.showKey(show)
    this.startUpload(show, buffer)
  }

  /* ─────────────────────────────  Synth scheduler  ───────────────────────────── */

  private startSynth(show: ShowState): void {
    const ctx = this.ctx
    if (!ctx || !this.masterGain || ctx.state !== 'running') return

    const nowSyncedMs = this.callbacks.getSyncedTimeMs()
    const originMs = show.startAtMs > 0 ? show.startAtMs : nowSyncedMs
    const stepMs = 60_000 / safeBpm(show.bpm) / 4

    if (this.timer !== null) {
      clearInterval(this.timer)
      this.timer = null
    }

    this.activeKind = 'synth'
    this.synthOriginMs = originMs
    this.synthStepMs = stepMs

    // Joining mid-show: find the next 16th-note onset, never restart at zero.
    const elapsedMs = nowSyncedMs - originMs
    this.nextStep = elapsedMs > 0 ? Math.floor(elapsedMs / stepMs) + 1 : 0

    this.playing = true
    this.lastStartAtMs = originMs
    this.lastLocalLeadMs = Math.max(0, originMs - nowSyncedMs)

    this.notifySchedule({
      startAtMs: originMs,
      localLeadMs: this.lastLocalLeadMs,
      trackId: show.track.id,
    })
    this.emitStatus()

    this.scheduleTick()
    this.timer = setInterval(() => this.scheduleTick(), SCHEDULER_INTERVAL_MS)
  }

  private scheduleTick(): void {
    const ctx = this.ctx
    if (!ctx || !this.masterGain || this.activeKind !== 'synth' || ctx.state !== 'running') return
    if (this.synthStepMs <= 0) return

    const syncedNowMs = this.callbacks.getSyncedTimeMs()
    const originMs = this.synthOriginMs
    const stepMs = this.synthStepMs
    const horizonMs = syncedNowMs + LOOKAHEAD_MS

    // If the tab was throttled and we fell far behind the grid, jump forward
    // rather than firing a burst of stale notes.
    if (originMs + this.nextStep * stepMs < syncedNowMs - 250) {
      this.nextStep = Math.floor((syncedNowMs - originMs) / stepMs) + 1
    }

    for (let guard = 0; guard < 64; guard++) {
      const targetSyncedMs = originMs + this.nextStep * stepMs
      if (targetSyncedMs > horizonMs) break

      // Fresh clock conversion every tick:
      //   when = ctx.currentTime + (targetSyncedMs - syncedNowMs) / 1000
      const when = ctx.currentTime + (targetSyncedMs - syncedNowMs) / 1000
      if (when >= ctx.currentTime - 0.03) {
        this.renderStep(this.nextStep, Math.max(when, ctx.currentTime + 0.002))
      }
      this.nextStep += 1
    }
  }

  private renderStep(step: number, when: number): void {
    const patternStep = ((step % STEP_PATTERN) + STEP_PATTERN) % STEP_PATTERN
    const beatIndex = Math.floor(patternStep / 4) % BASS_ROOTS_MIDI.length

    // Kick: four-on-the-floor plus a quiet syncopated ghost.
    if (patternStep % 4 === 0) {
      this.triggerKick(when, patternStep === 0 ? 0.92 : 0.84)
    } else if (patternStep % 8 === 7) {
      this.triggerKick(when, 0.2)
    }

    // Sub bass lands on the "and" of each beat.
    if (patternStep % 4 === 2) {
      const rootMidi = BASS_ROOTS_MIDI[beatIndex] ?? 33
      this.triggerBass(when, midiToHz(rootMidi))
    }

    // Triangle arpeggio, with a few octave-up accents across the 2-bar loop.
    const arpIndex = ARP_SEQUENCE[patternStep] ?? 0
    const semitone = ARP_SEMITONES[arpIndex] ?? 0
    const octave = ARP_OCTAVE_STEPS.includes(patternStep) ? 12 : 0
    this.triggerArp(when, midiToHz(ARP_BASE_MIDI + semitone + octave), patternStep % 4 === 0 ? 0.11 : 0.085)

    // Filtered noise hats; offbeats are louder, two open hats per bar.
    const offbeat = patternStep % 4 === 2
    const open = patternStep % 8 === 6
    const hatLevel = open ? 0.055 : offbeat ? 0.08 : 0.026
    this.triggerHat(when, hatLevel, open ? 0.16 : 0.045, step)
  }

  private triggerKick(when: number, level: number): void {
    const ctx = this.ctx
    const master = this.masterGain
    if (!ctx || !master) return

    const osc = ctx.createOscillator()
    const amp = ctx.createGain()
    osc.type = 'sine'
    osc.frequency.setValueAtTime(150, when)
    osc.frequency.exponentialRampToValueAtTime(45, when + 0.09)

    amp.gain.setValueAtTime(0.0001, when)
    amp.gain.exponentialRampToValueAtTime(level, when + 0.004)
    amp.gain.exponentialRampToValueAtTime(0.0001, when + 0.34)

    osc.connect(amp)
    amp.connect(master)
    osc.start(when)
    osc.stop(when + 0.36)
    this.trackVoice(osc, [amp])
  }

  private triggerBass(when: number, frequencyHz: number): void {
    const ctx = this.ctx
    const master = this.masterGain
    if (!ctx || !master) return

    const osc = ctx.createOscillator()
    const filter = ctx.createBiquadFilter()
    const amp = ctx.createGain()

    osc.type = 'sawtooth'
    osc.frequency.setValueAtTime(frequencyHz, when)

    filter.type = 'lowpass'
    filter.Q.value = 6
    filter.frequency.setValueAtTime(1_100, when)
    filter.frequency.exponentialRampToValueAtTime(160, when + 0.18)

    amp.gain.setValueAtTime(0.0001, when)
    amp.gain.exponentialRampToValueAtTime(0.2, when + 0.008)
    amp.gain.exponentialRampToValueAtTime(0.0008, when + 0.23)

    osc.connect(filter)
    filter.connect(amp)
    amp.connect(master)
    osc.start(when)
    osc.stop(when + 0.25)
    this.trackVoice(osc, [filter, amp])
  }

  private triggerArp(when: number, frequencyHz: number, level: number): void {
    const ctx = this.ctx
    const master = this.masterGain
    if (!ctx || !master) return

    const osc = ctx.createOscillator()
    const amp = ctx.createGain()
    osc.type = 'triangle'
    osc.frequency.setValueAtTime(frequencyHz, when)

    amp.gain.setValueAtTime(0.0001, when)
    amp.gain.exponentialRampToValueAtTime(level, when + 0.006)
    amp.gain.exponentialRampToValueAtTime(0.0001, when + 0.17)

    osc.connect(amp)
    amp.connect(master)
    osc.start(when)
    osc.stop(when + 0.19)
    this.trackVoice(osc, [amp])
  }

  private triggerHat(when: number, level: number, decay: number, step: number): void {
    const ctx = this.ctx
    const master = this.masterGain
    const noise = this.noiseBuffer
    if (!ctx || !master || !noise) return

    const src = ctx.createBufferSource()
    const highpass = ctx.createBiquadFilter()
    const amp = ctx.createGain()

    src.buffer = noise
    highpass.type = 'highpass'
    highpass.frequency.setValueAtTime(7_000, when)
    highpass.Q.value = 0.7

    amp.gain.setValueAtTime(0.0001, when)
    amp.gain.exponentialRampToValueAtTime(level, when + 0.002)
    amp.gain.exponentialRampToValueAtTime(0.0001, when + decay)

    const maxOffset = Math.max(0.001, noise.duration - decay - 0.02)
    const offset = (step * 0.037) % maxOffset

    src.connect(highpass)
    highpass.connect(amp)
    amp.connect(master)
    src.start(when, offset)
    src.stop(when + decay + 0.02)
    this.trackVoice(src, [highpass, amp])
  }

  /* ─────────────────────────────  Uploaded tracks  ───────────────────────────── */

  private startUpload(show: ShowState, buffer: AudioBuffer): void {
    const ctx = this.ctx
    const master = this.masterGain
    if (!ctx || !master || ctx.state !== 'running' || buffer.duration <= 0) return

    const nowSyncedMs = this.callbacks.getSyncedTimeMs()
    const originMs = show.startAtMs > 0 ? show.startAtMs : nowSyncedMs
    const leadMs = originMs - nowSyncedMs

    let offsetSec = 0
    let when: number
    if (leadMs >= 0) {
      when = ctx.currentTime + leadMs / 1000
    } else {
      offsetSec = -leadMs / 1000
      if (offsetSec >= buffer.duration) {
        // The whole track elapsed before this node could start; do not loop.
        this.playing = false
        this.activeKind = null
        this.lastStartAtMs = originMs
        this.lastLocalLeadMs = 0
        this.emitStatus()
        return
      }
      when = ctx.currentTime + 0.02
    }

    const source = ctx.createBufferSource()
    source.buffer = buffer
    source.loop = false
    source.connect(master)

    const token = this.generation
    source.onended = () => {
      if (token !== this.generation || this.activeUpload !== source) return
      this.activeUpload = null
      this.activeKind = null
      this.playing = false
      try {
        source.disconnect()
      } catch {
        // Already disconnected.
      }
      this.emitStatus()
    }

    this.activeUpload = source
    this.activeKind = 'upload'
    this.playing = true
    this.lastStartAtMs = originMs
    this.lastLocalLeadMs = Math.max(0, leadMs)

    try {
      source.start(when, offsetSec)
    } catch {
      source.onended = null
      this.activeUpload = null
      this.activeKind = null
      this.playing = false
      try {
        source.disconnect()
      } catch {
        // Already disconnected.
      }
      this.emitStatus()
      return
    }

    this.notifySchedule({
      startAtMs: originMs,
      localLeadMs: this.lastLocalLeadMs,
      trackId: show.track.id,
    })
    this.emitStatus()
  }

  /* ─────────────────────────────  Audio graph  ───────────────────────────── */

  /** Decode uploads before the first gesture without creating the playback
   *  AudioContext. AudioBuffers are portable across WebAudio contexts. */
  private createOfflineDecodeContext(): BaseAudioContext | null {
    const Ctor = getOfflineAudioContextConstructor()
    if (!Ctor) return null
    try {
      return new Ctor(1, 1, 48_000)
    } catch {
      return null
    }
  }

  private createContext(): boolean {
    const Ctor = getAudioContextConstructor()
    if (!Ctor) return false
    try {
      const ctx = new Ctor({ latencyHint: 'interactive' })
      this.ctx = ctx
      try {
        ctx.addEventListener('statechange', this.onContextStateChange)
      } catch {
        // State-change tracking is diagnostic; playback still works without it.
      }
      this.buildGraph(ctx)
      return true
    } catch {
      const ctx = this.ctx
      this.ctx = null
      this.resetGraphRefs()
      if (ctx) {
        try {
          ctx.removeEventListener('statechange', this.onContextStateChange)
          void ctx.close().catch(() => undefined)
        } catch {
          // Context failed during construction; nothing else to release.
        }
      }
      return false
    }
  }

  private buildGraph(ctx: AudioContext): void {
    const master = ctx.createGain()
    master.gain.value = MASTER_HEADROOM

    const limiter = ctx.createDynamicsCompressor()
    limiter.threshold.value = -10
    limiter.knee.value = 8
    limiter.ratio.value = 12
    limiter.attack.value = 0.003
    limiter.release.value = 0.25

    const analyser = ctx.createAnalyser()
    analyser.fftSize = 2048
    analyser.smoothingTimeConstant = 0.6

    master.connect(limiter)
    limiter.connect(analyser)

    this.masterGain = master
    this.analyser = analyser
    this.freqData = new Uint8Array(analyser.frequencyBinCount)
    this.noiseBuffer = makeNoiseBuffer(ctx, 2)
    this.rebuildRouting()
  }

  private rebuildRouting(): void {
    const ctx = this.ctx
    const analyser = this.analyser
    if (!ctx || !analyser) return

    const oldNodes = this.routeNodes
    const panner = ctx.createStereoPanner()
    const nodes: AudioNode[] = [panner]
    let pan = 0

    if (this.zone === 'LEFT') pan = -1
    else if (this.zone === 'RIGHT') pan = 1
    panner.pan.value = pan

    let tail: AudioNode = panner
    if (this.zone === 'SUB') {
      const lowpass = ctx.createBiquadFilter()
      lowpass.type = 'lowpass'
      lowpass.frequency.value = 140
      lowpass.Q.value = 0.7
      const boost = ctx.createGain()
      boost.gain.value = Math.pow(10, 2 / 20) // +2 dB
      panner.connect(lowpass)
      lowpass.connect(boost)
      nodes.push(lowpass, boost)
      tail = boost
    } else if (this.zone === 'WAVE') {
      const delay = ctx.createDelay(2)
      delay.delayTime.value = Math.min(1, this.seatIndex * 0.05)
      panner.connect(delay)
      nodes.push(delay)
      tail = delay
    }

    // Connect the new chain before detaching the old one so routing can change
    // mid-show without dropping the beat.
    analyser.connect(panner)
    tail.connect(ctx.destination)

    const oldFirst = oldNodes[0]
    if (oldFirst) {
      try {
        analyser.disconnect(oldFirst)
      } catch {
        // Old tap already gone.
      }
    }
    for (const node of oldNodes) {
      try {
        node.disconnect()
      } catch {
        // Already disconnected.
      }
    }
    this.routeNodes = nodes
  }

  private resetGraphRefs(): void {
    this.routeNodes = []
    this.masterGain = null
    this.analyser = null
    this.noiseBuffer = null
    this.freqData = null
    this.spectrumData = null
  }

  /* ─────────────────────────────  Lifecycle helpers  ───────────────────────────── */

  private readonly onContextStateChange = (): void => {
    if (this.disposed) return
    const ctx = this.ctx
    if (!ctx) return
    if (ctx.state === 'running') {
      this.unlocked = true
      if (this.show) this.applyShow(this.show)
    } else if (ctx.state === 'closed') {
      this.unlocked = false
    }
    this.emitStatus()
  }

  /** Stop every scheduled voice/source. The generation token invalidates any
   *  already-queued onended handlers so they cannot mutate current state. */
  private haltPlayback(): void {
    this.generation += 1
    this.clearScheduler()
    this.stopSweep()

    const upload = this.activeUpload
    this.activeUpload = null
    if (upload) {
      upload.onended = null
      try {
        upload.stop()
      } catch {
        // Already stopped.
      }
      try {
        upload.disconnect()
      } catch {
        // Already disconnected.
      }
    }

    for (const voice of this.voices) {
      voice.source.onended = null
      try {
        voice.source.stop()
      } catch {
        // Oscillator/source may already have ended.
      }
      this.disconnectVoice(voice)
    }
    this.voices.clear()

    this.activeKind = null
    this.playing = false
    this.nextStep = 0
  }

  private stopSweep(): void {
    const source = this.sweepSource
    const gain = this.sweepGain
    this.sweepSource = null
    this.sweepGain = null
    this.sweepActive = false

    if (source) {
      source.onended = null
      try {
        source.stop()
      } catch {
        // Already stopped.
      }
      try {
        source.disconnect()
      } catch {
        // Already disconnected.
      }
    }
    if (gain) {
      try {
        gain.disconnect()
      } catch {
        // Already disconnected.
      }
    }
  }

  private clearScheduler(): void {
    if (this.timer === null) return
    clearInterval(this.timer)
    this.timer = null
  }

  private trackVoice(source: AudioScheduledSourceNode, nodes: AudioNode[]): void {
    const voice: Voice = { source, nodes }
    this.voices.add(voice)
    source.onended = () => {
      this.voices.delete(voice)
      this.disconnectVoice(voice)
    }
  }

  private disconnectVoice(voice: Voice): void {
    try {
      voice.source.disconnect()
    } catch {
      // Already disconnected.
    }
    for (const node of voice.nodes) {
      try {
        node.disconnect()
      } catch {
        // Already disconnected.
      }
    }
  }

  private notifySchedule(info: { startAtMs: number; localLeadMs: number; trackId: string }): void {
    try {
      this.callbacks.onSchedule?.(info)
    } catch {
      // A consumer callback must never break the audio clock.
    }
  }

  private emitStatus(): void {
    if (this.disposed) return
    try {
      this.callbacks.onStatus?.(this.status)
    } catch {
      // A consumer callback must never break the audio clock.
    }
  }
}
