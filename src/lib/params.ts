import type { TransportMode, Zone } from '../core/types'
import { ZONES } from '../core/types'
import { normalizeRoomCode } from '../core/showMath'

export function parseTransportMode(value: string | null | undefined): TransportMode {
  if (value === 'local' || value === 'p2p') return value
  return 'hybrid'
}

export function parseSeat(value: string | null | undefined): number | undefined {
  if (!value) return undefined
  const seat = Number.parseInt(value, 10)
  return Number.isFinite(seat) && seat >= 1 && seat <= 99 ? seat : undefined
}

export function parseZone(value: string | null | undefined): Zone | undefined {
  if (!value) return undefined
  const zone = value.toUpperCase() as Zone
  return ZONES.includes(zone) ? zone : undefined
}

export function readRoomId(value: string | undefined): string | null {
  const normalized = normalizeRoomCode(value ?? '')
  return normalized.length === 4 ? normalized : null
}

/** Prefix an app path with Vite's configured base (GitHub Pages-safe). */
export function appPath(path: string): string {
  const base = import.meta.env.BASE_URL
  const normalized = path.replace(/^\/+/, '')
  return `${base}${normalized}`.replace(/\/{2,}/g, '/')
}

/** Absolute URL for QR codes and external shares. */
export function appUrl(path: string): string {
  return new URL(appPath(path), window.location.origin).toString()
}

export function routerBasename(): string | undefined {
  const base = import.meta.env.BASE_URL
  if (!base || base === '/' || base === './') return undefined
  return base.replace(/\/$/, '')
}
