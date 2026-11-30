import { LIGHT_MODES, type LightMode } from '../core/types'

const BAR_HEIGHTS = [28, 62, 44, 88, 54, 100, 36, 72, 90, 48, 78, 58, 96, 40, 68, 84, 52, 74, 34, 60]

function ModeArt({ mode }: { mode: LightMode }) {
  switch (mode) {
    case 'beat-strobe':
      return (
        <>
          <div className="absolute inset-0 bg-[repeating-linear-gradient(90deg,rgba(255,255,255,.17)_0_1px,transparent_1px_16px)] opacity-70" />
          <div className="absolute inset-0 animate-pulse-lock bg-[radial-gradient(circle_at_50%_50%,rgba(255,255,255,.95)_0%,rgba(255,255,255,.22)_22%,transparent_52%)]" />
          <div className="absolute inset-x-7 top-1/2 h-px -translate-y-1/2 bg-white shadow-[0_0_24px_rgba(255,255,255,.9)]" />
          <div className="absolute left-1/2 top-1/2 h-24 w-24 -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/25" />
        </>
      )
    case 'color-wave':
      return (
        <>
          <div className="absolute inset-0 bg-[linear-gradient(105deg,#00F0FF_0%,#8B5CFF_34%,#FF0055_68%,#FFB800_100%)] opacity-80" />
          <div className="absolute -left-12 top-6 h-36 w-36 animate-drift rounded-full bg-white/20 blur-2xl" />
          <div className="absolute bottom-0 left-1/2 h-28 w-52 animate-aurora rounded-full bg-neon-cyan/30 blur-2xl" />
          <div className="absolute -right-10 -top-10 h-40 w-40 animate-drift rounded-full bg-neon-magenta/30 blur-2xl [animation-delay:-3s]" />
          <div className="absolute inset-0 bg-[repeating-radial-gradient(circle_at_50%_120%,transparent_0_26px,rgba(255,255,255,.12)_27px_28px)] opacity-50" />
        </>
      )
    case 'audio-reactive':
      return (
        <>
          <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_50%_120%,rgba(255,0,85,.25),transparent_62%)]" />
          <div className="absolute inset-x-4 bottom-4 flex h-[92px] items-end gap-[3px]">
            {BAR_HEIGHTS.map((height, index) => (
              <span
                key={index}
                className="level-bar flex-1 rounded-t-sm bg-[linear-gradient(to_top,#FF0055,#8B5CFF_45%,#00F0FF)]"
                style={{
                  height: `${height}%`,
                  animationDelay: `${(index % 8) * 0.11}s`,
                  opacity: 0.45 + (height / 100) * 0.55,
                }}
              />
            ))}
          </div>
          <div className="absolute inset-x-0 top-6 text-center font-mono text-[8px] uppercase tracking-[0.24em] text-white/30">
            bass → luminance
          </div>
        </>
      )
    case 'rainbow-pulse':
      return (
        <>
          <div className="absolute left-1/2 top-1/2 h-[220px] w-[220px] -translate-x-1/2 -translate-y-1/2 animate-spin-slow rounded-full bg-[conic-gradient(from_40deg,#00F0FF,#B6FF3C,#FFB800,#FF0055,#8B5CFF,#00F0FF)] opacity-55 blur-[30px]" />
          <div className="absolute left-1/2 top-1/2 h-28 w-28 -translate-x-1/2 -translate-y-1/2 animate-spin-slower rounded-full border border-white/20" />
          <div className="absolute left-1/2 top-1/2 h-16 w-16 -translate-x-1/2 -translate-y-1/2 animate-breathe rounded-full bg-white/20 blur-md" />
        </>
      )
    case 'torch':
      return (
        <>
          <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_42%,#FFF8E7_0%,#FFD27A_18%,#FFB800_32%,#3F2300_72%,#080500_100%)]" />
          <div className="absolute left-1/2 top-1/2 h-24 w-24 -translate-x-1/2 -translate-y-1/2 animate-breathe rounded-full bg-white/80 blur-2xl" />
          <div className="absolute inset-x-10 top-[66%] h-px bg-white/50 shadow-[0_0_24px_4px_rgba(255,184,0,.55)]" />
          <div className="absolute left-1/2 top-1/2 h-36 w-36 -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/20" />
        </>
      )
    case 'blackout':
    default:
      return (
        <>
          <div className="absolute inset-0 bg-[#020308]" />
          <div className="absolute left-1/2 top-1/2 h-32 w-32 -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/[0.08]" />
          <div className="absolute left-1/2 top-1/2 h-20 w-20 -translate-x-1/2 -translate-y-1/2 rounded-full border border-dashed border-white/[0.06]" />
          <div className="absolute left-1/2 top-1/2 h-1.5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white/20" />
          <div className="absolute inset-x-0 top-6 text-center font-mono text-[8px] uppercase tracking-[0.24em] text-white/20">
            output 0%
          </div>
        </>
      )
  }
}

export function ModeGallery() {
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {LIGHT_MODES.map((mode, index) => (
        <article
          key={mode.id}
          className="group relative overflow-hidden rounded-2xl border border-white/[0.07] bg-[#080A12] transition duration-300 hover:-translate-y-1 hover:border-white/15 hover:shadow-[0_30px_70px_-38px_rgba(0,240,255,.55)]"
        >
          <div className="relative h-[148px] overflow-hidden">
            <ModeArt mode={mode.id} />
            <div className="absolute inset-0 bg-gradient-to-t from-[#080A12] via-transparent to-transparent opacity-70" />
            <span className="absolute left-3 top-3 flex h-5 items-center rounded-full border border-white/15 bg-black/35 px-2 font-mono text-[7px] uppercase tracking-[0.14em] text-white/45 backdrop-blur">
              0{index + 1}
            </span>
            <span
              className="absolute right-3 top-3 h-1.5 w-1.5 rounded-full"
              style={{ backgroundColor: mode.accent, boxShadow: `0 0 10px ${mode.accent}` }}
            />
          </div>
          <div className="relative border-t border-white/[0.06] px-4 pb-4 pt-3">
            <div className="flex items-center justify-between gap-3">
              <h3 className="font-display text-[13px] font-semibold tracking-[0.04em] text-white/85">
                {mode.label}
              </h3>
              <span className="font-mono text-[7px] uppercase tracking-[0.12em] text-white/20">
                mode
              </span>
            </div>
            <p className="mt-1.5 text-[10px] leading-4 text-white/30">{mode.hint}</p>
          </div>
          <span
            className="pointer-events-none absolute inset-x-0 top-0 h-px opacity-0 transition group-hover:opacity-100"
            style={{ background: `linear-gradient(90deg, ${mode.accent}, transparent 70%)` }}
          />
        </article>
      ))}
    </div>
  )
}
