import {
  DEFAULT_BPM,
  DEFAULT_PALETTE,
  PALETTES,
  type LightMode,
  type ShowState,
  type Zone,
  ZONE_ORDER,
} from './types'

export function createInitialShow(updatedBy: string, presetId = 'neon-128'): ShowState {
  return {
    revision: 0,
    playing: false,
    bpm: DEFAULT_BPM,
    track: {
      id: presetId,
      kind: 'synth',
      name: 'Neon Pulse',
      preset: presetId,
      durationMs: 0,
    },
    startAtMs: 0,
    lightMode: 'idle',
    palette: [...DEFAULT_PALETTE],
    seatCount: 0,
    updatedAtMs: Date.now(),
    updatedBy,
  }
}

/* ─────────────────────────────  Rooms & seats  ───────────────────────────── */

const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

export function normalizeRoomCode(raw: string): string {
  return raw
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 4)
}

export function isValidRoomCode(code: string): boolean {
  return /^[A-Z0-9]{4}$/.test(code)
}

export function generateRoomCode(): string {
  let out = ''
  const bytes = new Uint32Array(4)
  crypto.getRandomValues(bytes)
  for (let i = 0; i < 4; i++) out += ROOM_ALPHABET[bytes[i] % ROOM_ALPHABET.length]
  return out
}

export function defaultZoneForSeat(seatIndex: number): Zone {
  return ZONE_ORDER[(Math.max(1, seatIndex) - 1) % ZONE_ORDER.length]
}

export function cycleZone(zone: Zone, direction = 1): Zone {
  const index = ZONE_ORDER.indexOf(zone)
  return ZONE_ORDER[(index + direction + ZONE_ORDER.length) % ZONE_ORDER.length]
}

export function zoneShort(zone: Zone): string {
  return zone === 'WAVE' ? 'WV' : zone === 'ALL' ? 'ALL' : zone === 'SUB' ? 'SUB' : zone[0]
}

export function seatLabel(seatIndex: number): string {
  return `#${String(Math.max(0, seatIndex)).padStart(2, '0')}`
}

/* ─────────────────────────────  Formatting  ───────────────────────────── */

export function formatAccuracy(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) return '—'
  if (ms < 10) return ms.toFixed(1)
  return Math.round(ms).toString()
}

export function formatSigned(ms: number | null | undefined, digits = 1): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) return '—'
  const sign = ms >= 0 ? '+' : '−'
  return `${sign}${Math.abs(ms).toFixed(digits)}`
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

export function nodeLabel(): string {
  const suffix = Math.floor(Math.random() * 0xffff)
    .toString(16)
    .toUpperCase()
    .padStart(4, '0')
  return `NODE-${suffix}`
}

/**
 * UUIDv4 with a getRandomValues fallback. `crypto.randomUUID` is restricted to
 * secure contexts; a LAN demo over plain HTTP still needs stable node ids.
 */
export function createNodeId(): string {
  const api = globalThis.crypto
  if (api && typeof api.randomUUID === 'function') {
    try {
      return api.randomUUID()
    } catch {
      // Fall through to getRandomValues on restricted/insecure contexts.
    }
  }
  if (api && typeof api.getRandomValues === 'function') {
    const bytes = new Uint8Array(16)
    api.getRandomValues(bytes)
    bytes[6] = (bytes[6] & 0x0f) | 0x40
    bytes[8] = (bytes[8] & 0x3f) | 0x80
    const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('')
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
  }
  return `node-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

/* ─────────────────────────────  Beat grid  ───────────────────────────── */

export interface BeatGrid {
  /** Absolute 16th-note index since start. */
  step: number
  beat: number
  bar: number
  beatInBar: number
  /** 0..1 within the current 16th step. */
  stepPhase: number
  /** 0..1 within the current quarter-note beat. */
  beatPhase: number
  stepMs: number
}

export function getBeatGrid(
  startAtMs: number,
  bpm: number,
  nowMs: number,
  playing = true,
): BeatGrid {
  const safeBpm = clamp(bpm, 30, 300)
  const stepMs = 60_000 / safeBpm / 4
  if (!playing || startAtMs <= 0) {
    return { step: 0, beat: 0, bar: 0, beatInBar: 0, stepPhase: 0, beatPhase: 0, stepMs }
  }
  const elapsed = Math.max(0, nowMs - startAtMs)
  const stepFloat = elapsed / stepMs
  const step = Math.floor(stepFloat)
  const stepPhase = stepFloat - step
  const beatFloat = step / 4
  return {
    step,
    beat: Math.floor(beatFloat),
    bar: Math.floor(beatFloat / 4),
    beatInBar: Math.floor(beatFloat) % 4,
    stepPhase,
    beatPhase: (beatFloat % 1 + 1) % 1,
    stepMs,
  }
}

/* ─────────────────────────────  Color math  ───────────────────────────── */

export interface Rgb {
  r: number
  g: number
  b: number
}

export function hexToRgb(hex: string): Rgb {
  const clean = hex.replace('#', '').trim()
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean.padEnd(6, '0').slice(0, 6)
  const num = Number.parseInt(full, 16)
  if (!Number.isFinite(num)) return { r: 0, g: 240, b: 255 }
  return {
    r: (num >> 16) & 255,
    g: (num >> 8) & 255,
    b: num & 255,
  }
}

export function rgbToHex({ r, g, b }: Rgb): string {
  const to = (v: number) =>
    Math.round(clamp(v, 0, 255))
      .toString(16)
      .padStart(2, '0')
  return `#${to(r)}${to(g)}${to(b)}`.toUpperCase()
}

export function mixColor(a: string, b: string, t: number): string {
  const t2 = clamp(t, 0, 1)
  const ca = hexToRgb(a)
  const cb = hexToRgb(b)
  return rgbToHex({
    r: ca.r + (cb.r - ca.r) * t2,
    g: ca.g + (cb.g - ca.g) * t2,
    b: ca.b + (cb.b - ca.b) * t2,
  })
}

export function rgbToCss(hex: string, alpha = 1): string {
  const { r, g, b } = hexToRgb(hex)
  return `rgba(${r}, ${g}, ${b}, ${clamp(alpha, 0, 1).toFixed(3)})`
}

/** Sample a looping palette at t ∈ [0,1). */
export function paletteAt(palette: string[], t: number): string {
  const colors = palette.length > 0 ? palette : PALETTES[0].colors
  const wrapped = ((t % 1) + 1) % 1
  const scaled = wrapped * colors.length
  const index = Math.floor(scaled) % colors.length
  const next = (index + 1) % colors.length
  const local = scaled - Math.floor(scaled)
  // Ease between palette stops so neon sweeps feel continuous.
  const eased = local * local * (3 - 2 * local)
  return mixColor(colors[index], colors[next], eased)
}

/** Seat position across the room, 0..1. The last node does not wrap to seat 1. */
export function seatRatio(seatIndex: number, seatCount: number): number {
  if (seatCount <= 1) return 0
  return clamp((Math.max(1, seatIndex) - 1) / seatCount, 0, 1)
}

/* ─────────────────────────────  Light frames  ───────────────────────────── */

export interface LightFrame {
  color: string
  /** Base accent color for glow layers. */
  glow: string
  /** 0..1 beat phase, used by HUD + tests. */
  phase: number
  /** Brightness multiplier 0..1.2. */
  intensity: number
  flash: boolean
  step: number
}

export interface LightFrameInput {
  mode: LightMode
  nowMs: number
  startAtMs: number
  bpm: number
  seatIndex: number
  seatCount: number
  palette: string[]
  bass: number
  playing: boolean
}

const OFF = '#07080D'
const BLACK = '#000000'

/**
 * Pure renderer state. Both the DOM light engine and the host previews call
 * this, and it is a deterministic function of the synchronized clock.
 */
export function computeLightFrame(input: LightFrameInput): LightFrame {
  const { mode, nowMs, startAtMs, bpm, seatIndex, seatCount, palette, bass, playing } = input
  const grid = getBeatGrid(startAtMs, bpm, nowMs, playing)
  const ratio = seatRatio(seatIndex, Math.max(1, seatCount))
  const elapsed = playing ? Math.max(0, nowMs - startAtMs) / 1000 : 0
  const active = playing && startAtMs > 0

  switch (mode) {
    case 'beat-strobe': {
      const flash = active && grid.beatPhase < 0.12
      return {
        color: flash ? mixColor(palette[0] ?? '#00F0FF', '#FFFFFF', 0.85) : '#05060B',
        glow: palette[0] ?? '#00F0FF',
        phase: grid.beatPhase,
        intensity: flash ? 1 : 0.08,
        flash,
        step: grid.step,
      }
    }
    case 'color-wave': {
      const t = 0.03 + ratio * 0.9 + elapsed * 0.045 + grid.beat * 0.012
      const color = paletteAt(palette, t)
      return {
        color,
        glow: paletteAt(palette, t + 0.08),
        phase: grid.beatPhase,
        intensity: 0.82 + 0.18 * Math.sin(grid.beatPhase * Math.PI),
        flash: grid.beatPhase < 0.06 && active,
        step: grid.step,
      }
    }
    case 'audio-reactive': {
      const energy = clamp(bass, 0, 1)
      const base = paletteAt(palette, 0.1 + ratio * 0.6 + elapsed * 0.03)
      const color = mixColor('#0A0C14', base, 0.3 + energy * 0.7)
      return {
        color,
        glow: base,
        phase: grid.beatPhase,
        intensity: 0.35 + energy * 0.9,
        flash: energy > 0.72,
        step: grid.step,
      }
    }
    case 'rainbow-pulse': {
      const hue = (ratio * 0.35 + elapsed * 0.09) % 1
      const base = paletteAt(palette, hue)
      const pulse = 0.6 + 0.4 * Math.sin((elapsed * bpm * Math.PI * 2) / 60)
      return {
        color: base,
        glow: paletteAt(palette, hue + 0.25),
        phase: grid.beatPhase,
        intensity: 0.35 + pulse * 0.65,
        flash: grid.beatPhase < 0.05 && active,
        step: grid.step,
      }
    }
    case 'torch': {
      const flash = active ? grid.beatPhase < 0.2 : true
      return {
        color: flash ? '#FFF8E7' : '#0A0A0A',
        glow: '#FFE7A8',
        phase: grid.beatPhase,
        intensity: flash ? 1 : 0.2,
        flash,
        step: grid.step,
      }
    }
    case 'blackout':
      return { color: BLACK, glow: BLACK, phase: grid.beatPhase, intensity: 0, flash: false, step: grid.step }
    case 'idle':
    default:
      return { color: OFF, glow: OFF, phase: grid.beatPhase, intensity: 0.15, flash: false, step: grid.step }
  }
}

/** Host-side mini preview (no per-node analyser energy). */
export function previewNodeColor(show: ShowState, seatIndex: number, nowMs: number): string {
  return computeLightFrame({
    mode: show.lightMode,
    nowMs,
    startAtMs: show.startAtMs,
    bpm: show.bpm,
    seatIndex,
    seatCount: Math.max(1, show.seatCount),
    palette: show.palette,
    bass: 0.5,
    playing: show.playing,
  }).color
}
