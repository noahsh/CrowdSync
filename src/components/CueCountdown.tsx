import { useEffect, useId, useState } from 'react'
import type { GuestSession } from '../core/guestSession'
import type { ShowState } from '../core/types'
import { rgbToCss } from '../core/showMath'
import { BrandMark } from './Brand'

/**
 * Synchronized pre-roll. Reads the host clock directly so every phone's ring
 * collapses and the number hits zero on the same frame.
 */
export function CueCountdown({
  session,
  show,
  seatIndex,
}: {
  session: GuestSession
  show: ShowState
  seatIndex: number
}) {
  const [remaining, setRemaining] = useState(0)
  const rawId = useId()
  const gradientId = `cue-grad-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`
  const palette = show.palette.length > 0 ? show.palette : ['#00F0FF', '#8B5CFF', '#FF0055']
  const radius = 136
  const circumference = 2 * Math.PI * radius

  useEffect(() => {
    let raf = 0
    const tick = () => {
      const next =
        show.playing && show.startAtMs > 0
          ? Math.max(0, show.startAtMs - session.getSyncedTimeMs())
          : 0
      setRemaining(next)
      if (next > 0) raf = requestAnimationFrame(tick)
    }
    tick()
    return () => cancelAnimationFrame(raf)
  }, [session, show.playing, show.startAtMs])

  if (remaining <= 0) return null

  const progress = Math.min(1, remaining / 1500)
  const seconds = (remaining / 1000).toFixed(1)
  const seat = `SEAT #${String(Math.max(1, seatIndex)).padStart(2, '0')}`

  return (
    <div
      className="pointer-events-none absolute inset-0 z-30 flex flex-col items-center justify-center bg-[#04050A]/78 backdrop-blur-[6px]"
      aria-hidden="true"
      data-testid="cue-countdown"
    >
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_48%,rgba(0,240,255,.09),transparent_56%),radial-gradient(circle_at_50%_100%,rgba(255,0,85,.05),transparent_45%)]" />
      <div className="pointer-events-none absolute inset-x-0 top-0 h-36 bg-gradient-to-b from-[#04050A] via-[#04050A]/75 to-transparent" />

      <div
        className="absolute inset-x-0 top-0 flex items-center justify-between px-5"
        style={{ paddingTop: 'max(16px, env(safe-area-inset-top))' }}
      >
        <div className="flex items-center gap-2.5">
          <BrandMark className="h-7 w-7" />
          <div>
            <div className="font-display text-[10px] font-semibold tracking-[0.24em] text-white/75">
              CROWD<span className="text-neon-cyan">SYNC</span>
            </div>
            <div className="mt-0.5 font-mono text-[7px] uppercase tracking-[0.16em] text-white/25">
              Stage pre-roll
            </div>
          </div>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-neon-cyan/20 bg-neon-cyan/[0.05] px-2.5 py-1 font-mono text-[7px] uppercase tracking-[0.14em] text-neon-cyan/70">
          <span className="h-1 w-1 animate-pulse-lock rounded-full bg-neon-cyan" />
          Armed
        </span>
      </div>

      <div className="relative flex h-[310px] w-[310px] items-center justify-center">
        <div className="absolute inset-0 animate-ring rounded-full border border-neon-cyan/20" />
        <div className="absolute inset-[26px] rounded-full border border-white/[0.06]" />
        <svg viewBox="0 0 320 320" className="absolute inset-0 h-full w-full -rotate-90">
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="1" y2="1">
              {palette.map((color, index) => (
                <stop
                  key={`${color}-${index}`}
                  offset={`${(index / Math.max(1, palette.length - 1)) * 100}%`}
                  stopColor={color}
                />
              ))}
            </linearGradient>
          </defs>
          <circle cx="160" cy="160" r={radius} fill="none" stroke="rgba(255,255,255,.07)" strokeWidth="2" />
          <circle
            cx="160"
            cy="160"
            r={radius}
            fill="none"
            stroke={`url(#${gradientId})`}
            strokeWidth="3"
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={circumference * (1 - progress)}
            style={{ filter: `drop-shadow(0 0 9px ${rgbToCss(palette[0], 0.75)})` }}
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <div className="font-mono text-[8px] uppercase tracking-[0.32em] text-neon-cyan/65">
            Cue in
          </div>
          <div className="numeric mt-1 flex items-baseline font-display text-[4.4rem] font-bold leading-none tracking-[-0.06em] text-white">
            {seconds}
            <span className="ml-1 text-lg font-medium tracking-normal text-white/30">s</span>
          </div>
          <div className="mt-3 flex items-center gap-1.5">
            {palette.slice(0, 5).map((color, index) => (
              <span
                key={`${color}-${index}`}
                className="h-1 w-8 rounded-full"
                style={{ backgroundColor: color, opacity: 0.75 }}
              />
            ))}
          </div>
          <div className="mt-3 font-mono text-[8px] uppercase tracking-[0.2em] text-white/35">
            Synced to master clock
          </div>
        </div>
      </div>
      <div className="relative mt-3 flex items-center gap-2">
        <span className="rounded-full border border-white/10 bg-black/35 px-3 py-1 font-mono text-[8px] uppercase tracking-[0.14em] text-white/40 backdrop-blur">
          {seat}
        </span>
        <span className="rounded-full border border-neon-cyan/20 bg-neon-cyan/[0.05] px-3 py-1 font-mono text-[8px] uppercase tracking-[0.14em] text-neon-cyan/70">
          Audio armed
        </span>
      </div>
    </div>
  )
}
