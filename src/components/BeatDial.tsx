import { useId } from 'react'
import { getBeatGrid } from '../core/showMath'
import { useNow } from '../state/sessions'

/**
 * Compact master-clock dial: one revolution per beat, four pips for the bar.
 * It updates at 20fps but is isolated from the rest of the console tree.
 */
export function BeatDial({
  bpm,
  startAtMs,
  playing,
  size = 76,
  className = '',
}: {
  bpm: number
  startAtMs: number
  playing: boolean
  size?: number
  className?: string
}) {
  const now = useNow(50)
  const rawId = useId()
  const gradientId = `beat-grad-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`
  const grid = getBeatGrid(startAtMs, bpm, now, playing)
  const active = playing && startAtMs > 0
  const radius = 38
  const circumference = 2 * Math.PI * radius
  const progress = active ? grid.beatPhase : 0
  const headAngle = (-90 + progress * 360) * (Math.PI / 180)
  const headX = 48 + radius * Math.cos(headAngle)
  const headY = 48 + radius * Math.sin(headAngle)

  return (
    <div
      className={`relative shrink-0 ${className}`}
      style={{ width: size, height: size }}
      aria-label={active ? `Bar ${grid.bar + 1}, beat ${grid.beatInBar + 1}` : 'Show clock idle'}
      role="img"
    >
      <div className="absolute inset-[14%] rounded-full bg-[radial-gradient(circle,rgba(0,240,255,.1),transparent_68%)]" />
      <svg viewBox="0 0 96 96" className="absolute inset-0 h-full w-full -rotate-90">
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#00F0FF" />
            <stop offset="0.55" stopColor="#8B5CFF" />
            <stop offset="1" stopColor="#FF0055" />
          </linearGradient>
        </defs>
        <circle cx="48" cy="48" r={radius} fill="none" stroke="rgba(255,255,255,.075)" strokeWidth="2.2" />
        <circle
          cx="48"
          cy="48"
          r={radius}
          fill="none"
          stroke={`url(#${gradientId})`}
          strokeWidth="2.6"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - progress)}
          className="transition-[stroke-dashoffset] duration-75 ease-linear"
          style={{ filter: active ? 'drop-shadow(0 0 5px rgba(0,240,255,.65))' : undefined }}
        />
        {[0, 1, 2, 3].map((index) => {
          const angle = (-90 + index * 90) * (Math.PI / 180)
          const x = 48 + 47 * Math.cos(angle)
          const y = 48 + 47 * Math.sin(angle)
          const lit = active && index === grid.beatInBar
          return (
            <circle
              key={index}
              cx={x}
              cy={y}
              r={lit ? 2.2 : 1.4}
              fill={lit ? '#00F0FF' : 'rgba(255,255,255,.2)'}
              style={lit ? { filter: 'drop-shadow(0 0 5px rgba(0,240,255,.9))' } : undefined}
            />
          )
        })}
        {active && (
          <circle cx={headX} cy={headY} r="3" fill="#FFFFFF" style={{ filter: 'drop-shadow(0 0 6px #00F0FF)' }} />
        )}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        {active ? (
          <>
            <span className="numeric font-display text-lg font-bold leading-none text-white">
              {grid.beatInBar + 1}
            </span>
            <span className="mt-1 font-mono text-[6px] uppercase tracking-[0.18em] text-white/30">of 4</span>
          </>
        ) : (
          <>
            <span className="h-1.5 w-1.5 rounded-full bg-white/25" />
            <span className="mt-2 font-mono text-[6px] uppercase tracking-[0.18em] text-white/25">
              idle
            </span>
          </>
        )}
      </div>
    </div>
  )
}
