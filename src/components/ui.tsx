import type { ReactNode } from 'react'
import { ZONES, SYNC_TARGET_MS, type Zone } from '../core/types'
import { formatAccuracy } from '../core/showMath'

export function Panel({
  title,
  kicker,
  actions,
  children,
  className = '',
  bodyClassName = '',
  padded = true,
}: {
  title?: ReactNode
  kicker?: ReactNode
  actions?: ReactNode
  children: ReactNode
  className?: string
  bodyClassName?: string
  padded?: boolean
}) {
  return (
    <section className={`glass-panel flex min-w-0 flex-col overflow-hidden ${className}`}>
      {(title || actions) && (
        <header className="flex items-start justify-between gap-3 border-b border-white/[0.06] px-4 py-3 sm:px-5">
          <div className="min-w-0">
            {kicker && <div className="telemetry truncate">{kicker}</div>}
            {title && (
              <h2 className="mt-1 truncate font-display text-[13px] font-semibold tracking-[0.18em] text-white/90">
                {title}
              </h2>
            )}
          </div>
          {actions && <div className="shrink-0">{actions}</div>}
        </header>
      )}
      <div className={`${padded ? 'p-4 sm:p-5' : ''} ${bodyClassName}`}>{children}</div>
    </section>
  )
}

export type Tone = 'cyan' | 'lime' | 'amber' | 'magenta' | 'violet' | 'neutral'

const DOT_TONES: Record<Tone, string> = {
  cyan: 'bg-neon-cyan shadow-[0_0_10px_rgba(0,240,255,.9)]',
  lime: 'bg-neon-lime shadow-[0_0_10px_rgba(182,255,60,.8)]',
  amber: 'bg-neon-amber shadow-[0_0_10px_rgba(255,184,0,.8)]',
  magenta: 'bg-neon-magenta shadow-[0_0_10px_rgba(255,0,85,.85)]',
  violet: 'bg-neon-violet shadow-[0_0_10px_rgba(139,92,255,.8)]',
  neutral: 'bg-white/30',
}

export function StatusDot({
  tone = 'cyan',
  pulse = false,
  className = '',
}: {
  tone?: Tone
  pulse?: boolean
  className?: string
}) {
  return (
    <span
      className={`inline-block h-1.5 w-1.5 shrink-0 rounded-full ${DOT_TONES[tone]} ${
        pulse ? 'animate-pulse-lock' : ''
      } ${className}`}
    />
  )
}

const ACCURACY_TONES: Record<Tone, string> = {
  cyan: 'border-neon-cyan/40 bg-neon-cyan/[0.08] text-neon-cyan',
  lime: 'border-neon-lime/40 bg-neon-lime/[0.07] text-neon-lime',
  amber: 'border-neon-amber/40 bg-neon-amber/[0.07] text-neon-amber',
  magenta: 'border-neon-magenta/40 bg-neon-magenta/[0.07] text-neon-magenta',
  violet: 'border-neon-violet/40 bg-neon-violet/[0.07] text-neon-violet',
  neutral: 'border-white/10 bg-white/[0.03] text-white/45',
}

export function AccuracyBadge({
  accuracyMs,
  className = '',
  waitingLabel = 'AWAITING LOCK',
  compact = false,
  testId = 'sync-badge',
}: {
  accuracyMs: number | null | undefined
  className?: string
  waitingLabel?: string
  compact?: boolean
  testId?: string
}) {
  const tone: Tone =
    accuracyMs === null || accuracyMs === undefined
      ? 'neutral'
      : accuracyMs <= 5
        ? 'cyan'
        : accuracyMs <= SYNC_TARGET_MS
          ? 'lime'
          : 'magenta'

  return (
    <span
      className={`inline-flex items-center gap-2 rounded-full border numeric ${ACCURACY_TONES[tone]} ${
        compact ? 'px-2 py-1 text-[10px]' : 'px-3 py-1.5 text-xs'
      } ${className}`}
      data-testid={testId}
    >
      <StatusDot tone={tone} pulse={accuracyMs !== null && accuracyMs !== undefined} />
      {accuracyMs === null || accuracyMs === undefined ? (
        <span className="tracking-[0.12em]">{waitingLabel}</span>
      ) : (
        <span className="font-semibold tracking-[0.04em]">
          ±{formatAccuracy(accuracyMs)}
          <span className="ml-0.5 text-[9px] opacity-60">MS</span>
        </span>
      )}
    </span>
  )
}

export function Metric({
  label,
  value,
  unit,
  hint,
  tone = 'neutral',
  className = '',
}: {
  label: string
  value: ReactNode
  unit?: string
  hint?: string
  tone?: Tone
  className?: string
}) {
  const valueTone =
    tone === 'cyan'
      ? 'text-neon-cyan'
      : tone === 'magenta'
        ? 'text-neon-magenta'
        : tone === 'lime'
          ? 'text-neon-lime'
          : tone === 'amber'
            ? 'text-neon-amber'
            : 'text-white/90'
  return (
    <div className={className}>
      <div className="telemetry">{label}</div>
      <div className="mt-1.5 flex items-baseline gap-1.5">
        <span className={`numeric font-display text-xl font-semibold ${valueTone}`}>{value}</span>
        {unit && <span className="text-[10px] uppercase tracking-[0.15em] text-white/35">{unit}</span>}
      </div>
      {hint && <div className="mt-1 text-[10px] leading-relaxed text-white/35">{hint}</div>}
    </div>
  )
}

const ZONE_LABELS: Record<Zone, string> = {
  ALL: 'ALL',
  LEFT: 'L',
  RIGHT: 'R',
  SUB: 'SUB',
  WAVE: 'WV',
}

const ZONE_STYLES: Record<Zone, string> = {
  ALL: 'text-neon-cyan',
  LEFT: 'text-[#7bd8ff]',
  RIGHT: 'text-[#ff7aa8]',
  SUB: 'text-neon-amber',
  WAVE: 'text-neon-violet',
}

export function ZonePill({ zone, className = '' }: { zone: Zone; className?: string }) {
  return (
    <span
      className={`inline-flex items-center rounded-md border border-white/12 bg-black/30 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-[0.16em] ${ZONE_STYLES[zone]} ${className}`}
    >
      {zone}
    </span>
  )
}

export function ZoneButtons({
  value,
  onChange,
  testIdPrefix,
  className = '',
}: {
  value: Zone
  onChange: (zone: Zone) => void
  testIdPrefix?: string
  className?: string
}) {
  return (
    <div className={`flex flex-wrap items-center gap-1 ${className}`}>
      {ZONES.map((zone) => (
        <button
          key={zone}
          type="button"
          className={`zone-btn ${value === zone ? 'zone-btn-active' : ''}`}
          aria-pressed={value === zone}
          onClick={(event) => {
            event.stopPropagation()
            onChange(zone)
          }}
          data-testid={testIdPrefix ? `${testIdPrefix}-${zone.toLowerCase()}` : undefined}
          title={`Assign ${zone}`}
        >
          {ZONE_LABELS[zone]}
        </button>
      ))}
    </div>
  )
}

export function Kbd({ children }: { children: ReactNode }) {
  return (
    <span className="rounded border border-white/15 bg-white/[0.05] px-1.5 py-0.5 text-[9px] uppercase tracking-[0.12em] text-white/55">
      {children}
    </span>
  )
}
