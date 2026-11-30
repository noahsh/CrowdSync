import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Backdrop } from '../components/Backdrop'
import { Brand, BrandMark } from '../components/Brand'
import { ModeGallery } from '../components/ModeGallery'
import {
  ArrowRightIcon,
  BoltIcon,
  LockIcon,
  QrIcon,
  SignalIcon,
  SparkIcon,
  TorchIcon,
  UsersIcon,
  VolumeIcon,
  WaveIcon,
} from '../components/icons'
import { StatusDot } from '../components/ui'
import { generateRoomCode, isValidRoomCode, normalizeRoomCode } from '../core/showMath'
import { SOURCE_URL } from '../lib/links'

const STATS = [
  { value: '±15', unit: 'ms', label: 'Clock lock target' },
  { value: '128', unit: 'bpm', label: 'Local synth engine' },
  { value: '0', unit: 'servers', label: 'Backend required' },
  { value: '4', unit: 'nodes', label: 'Instant simulator' },
]

const TICKER = [
  'Cristian clock sync',
  '12-sample jitter filter',
  '5s automatic re-lock',
  '1.5s future scheduling',
  'seat-mapped light field',
  'WebAudio local DSP',
  'Trystero WebRTC',
  'BroadcastChannel fallback',
  'screen wake lock',
  'torch fallback',
  'zero servers',
]

const TECH = [
  {
    label: 'Clock',
    title: 'Cristian sync',
    detail: 'NTP-style ping/pong, a 12-sample trimmed window, and a 5s drift re-lock.',
    icon: LockIcon,
    tone: 'text-neon-cyan',
  },
  {
    label: 'Audio',
    title: 'Local DSP',
    detail: 'Every node renders the same synth. Cues are scheduled 1500ms into the future.',
    icon: VolumeIcon,
    tone: 'text-neon-magenta',
  },
  {
    label: 'Light',
    title: 'Seat-mapped field',
    detail: 'Each phone becomes a pixel: color wave, beat strobe, bass response and torch.',
    icon: WaveIcon,
    tone: 'text-neon-lime',
  },
  {
    label: 'Transport',
    title: 'Trystero + BC',
    detail: 'Peer-to-peer WebRTC across devices, with a same-browser bus for demos and tests.',
    icon: SignalIcon,
    tone: 'text-neon-violet',
  },
  {
    label: 'Privacy',
    title: 'Fade to black',
    detail: 'Ephemeral 4-character capability codes. No accounts, no database, no pixels stored.',
    icon: QrIcon,
    tone: 'text-neon-amber',
  },
  {
    label: 'Output',
    title: 'Torch fallback',
    detail: 'Hardware torch where Android supports it; max-brightness screen strobe everywhere else.',
    icon: TorchIcon,
    tone: 'text-[#ff8b66]',
  },
]

const STEPS = [
  {
    index: '01',
    title: 'Scan the room',
    body: 'One QR code opens a browser node. No install, no account, no native app review queue.',
    icon: UsersIcon,
    tone: 'text-neon-cyan',
  },
  {
    index: '02',
    title: 'Lock the clock',
    body: 'NTP-style ping/pong over WebRTC. A trimmed 12-sample window hunts jitter down to ±ms.',
    icon: LockIcon,
    tone: 'text-neon-magenta',
  },
  {
    index: '03',
    title: 'Drop the show',
    body: 'Every phone schedules the same sample and maps its own pixel in the light field. One cue.',
    icon: BoltIcon,
    tone: 'text-neon-lime',
  },
]

function PointerSpotlight() {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const node = ref.current
    if (!node) return
    let raf = 0
    const onMove = (event: PointerEvent) => {
      cancelAnimationFrame(raf)
      raf = requestAnimationFrame(() => {
        node.style.setProperty('--mx', `${event.clientX}px`)
        node.style.setProperty('--my', `${event.clientY}px`)
      })
    }
    window.addEventListener('pointermove', onMove, { passive: true })
    return () => {
      window.removeEventListener('pointermove', onMove)
      cancelAnimationFrame(raf)
    }
  }, [])
  return <div ref={ref} className="spotlight pointer-events-none fixed inset-0 z-[2] hidden md:block" />
}

function TickerBand() {
  return (
    <div className="relative overflow-hidden border-y border-white/[0.06] bg-black/20 py-3">
      <div className="pointer-events-none absolute inset-y-0 left-0 z-10 w-24 bg-gradient-to-r from-obsidian to-transparent" />
      <div className="pointer-events-none absolute inset-y-0 right-0 z-10 w-24 bg-gradient-to-l from-obsidian to-transparent" />
      <div className="flex w-max animate-marquee items-center">
        {[0, 1].map((copy) => (
          <div key={copy} className="flex items-center">
            {TICKER.map((item, index) => (
              <span
                key={`${copy}-${item}`}
                className="flex items-center gap-5 px-5 font-mono text-[9px] uppercase tracking-[0.2em] text-white/30"
              >
                <span
                  className="h-1 w-1 rounded-full"
                  style={{
                    backgroundColor: index % 3 === 0 ? '#00F0FF' : index % 3 === 1 ? '#FF0055' : '#B6FF3C',
                    boxShadow: `0 0 7px ${index % 3 === 0 ? '#00F0FF' : index % 3 === 1 ? '#FF0055' : '#B6FF3C'}`,
                  }}
                />
                {item}
              </span>
            ))}
          </div>
        ))}
      </div>
    </div>
  )
}

function GuestOrb({
  className,
  color,
  seat,
  zone,
  delay,
}: {
  className: string
  color: string
  seat: string
  zone: string
  delay: string
}) {
  return (
    <div className={`absolute animate-drift ${className}`} style={{ animationDelay: delay }}>
      <div
        className="w-[142px] rounded-2xl border bg-[#0A0C15]/90 p-3 shadow-[0_18px_40px_-18px_rgba(0,0,0,.9)] backdrop-blur"
        style={{ borderColor: `${color}55`, boxShadow: `0 0 30px -18px ${color}` }}
      >
        <div className="flex items-center justify-between">
          <span className="text-[9px] uppercase tracking-[0.18em] text-white/35">SEAT {seat}</span>
          <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: color }} />
        </div>
        <div className="mt-2 flex items-end gap-1">
          {[0.35, 0.7, 1, 0.55, 0.9, 0.42, 0.75].map((height, index) => (
            <span
              key={index}
              className="w-1 rounded-full"
              style={{
                backgroundColor: color,
                opacity: 0.3 + height * 0.65,
                height: `${8 + height * 18}px`,
              }}
            />
          ))}
        </div>
        <div className="mt-2 flex items-center justify-between">
          <span className="text-[9px] uppercase tracking-[0.15em]" style={{ color }}>
            {zone}
          </span>
          <span className="numeric text-[9px] text-white/30">LOCKED</span>
        </div>
      </div>
    </div>
  )
}

function SwarmVisual() {
  return (
    <div className="relative mx-auto w-full max-w-[500px]">
      <div className="pointer-events-none absolute -inset-10 rounded-full bg-[radial-gradient(circle,rgba(0,240,255,.14),transparent_62%)]" />
      <div className="stage-grid scanlines relative aspect-[1.08] overflow-hidden rounded-[26px] border border-white/[0.08] bg-[#080A12] shadow-[0_50px_120px_-60px_rgba(0,240,255,.5)]">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_45%,rgba(0,240,255,.08),transparent_55%)]" />
        <div className="pointer-events-none absolute left-1/2 top-1/2 h-[188px] w-[188px] -translate-x-1/2 -translate-y-1/2 animate-spin-slow rounded-full bg-[conic-gradient(from_0deg,transparent_0deg,rgba(0,240,255,.55)_38deg,rgba(139,92,255,.22)_82deg,transparent_132deg,transparent_360deg)] opacity-70 [mask-image:radial-gradient(circle,transparent_66%,black_67%,black_70%,transparent_71%)]" />
        <div className="pointer-events-none absolute left-1/2 top-1/2 h-[240px] w-[240px] -translate-x-1/2 -translate-y-1/2 animate-spin-slower rounded-full border border-dashed border-white/[0.06]" />

        <span className="pointer-events-none absolute left-3 top-3 z-10 h-4 w-4 border-l border-t border-neon-cyan/30" />
        <span className="pointer-events-none absolute right-3 top-3 z-10 h-4 w-4 border-r border-t border-neon-cyan/30" />
        <span className="pointer-events-none absolute bottom-3 left-3 z-10 h-4 w-4 border-b border-l border-neon-cyan/20" />
        <span className="pointer-events-none absolute bottom-3 right-3 z-10 h-4 w-4 border-b border-r border-neon-cyan/20" />

        <div className="absolute left-4 top-4 flex items-center gap-2">
          <StatusDot tone="lime" pulse />
          <span className="telemetry-strong text-[9px]">LIVE SWARM</span>
        </div>
        <div className="absolute left-1/2 top-4 -translate-x-1/2 whitespace-nowrap rounded-full border border-white/10 bg-black/45 px-2.5 py-1 font-mono text-[8px] uppercase tracking-[0.16em] text-white/45 backdrop-blur">
          node lock ±0.4 ms
        </div>

        <svg className="absolute inset-0 h-full w-full" viewBox="0 0 500 463" aria-hidden="true">
          <path className="animate-dash" d="M250 236 L96 116" stroke="rgba(0,240,255,.28)" strokeWidth="1" fill="none" />
          <path className="animate-dash" d="M250 236 L404 102" stroke="rgba(255,0,85,.25)" strokeWidth="1" fill="none" />
          <path className="animate-dash" d="M250 236 L354 370" stroke="rgba(182,255,60,.22)" strokeWidth="1" fill="none" />
          <circle cx="250" cy="236" r="104" fill="none" stroke="rgba(255,255,255,.035)" />
          <circle cx="250" cy="236" r="152" fill="none" stroke="rgba(255,255,255,.025)" />
          <circle cx="250" cy="236" r="5" fill="#00F0FF" />
          <circle r="2.4" fill="#00F0FF" style={{ filter: 'drop-shadow(0 0 5px #00F0FF)' }}>
            <animateMotion dur="3.6s" repeatCount="indefinite" path="M250 236 L96 116" begin="0s" />
          </circle>
          <circle r="2.2" fill="#FF0055" style={{ filter: 'drop-shadow(0 0 5px #FF0055)' }}>
            <animateMotion dur="4.1s" repeatCount="indefinite" path="M250 236 L404 102" begin="-1.4s" />
          </circle>
          <circle r="2" fill="#B6FF3C" style={{ filter: 'drop-shadow(0 0 5px #B6FF3C)' }}>
            <animateMotion dur="4.8s" repeatCount="indefinite" path="M250 236 L354 370" begin="-2.7s" />
          </circle>
        </svg>

        <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2">
          <div className="relative flex h-[140px] w-[140px] items-center justify-center rounded-full border border-neon-cyan/25 bg-[#071016]/95 shadow-[0_0_80px_-18px_rgba(0,240,255,.8)]">
            <div className="absolute inset-[-14px] animate-ring rounded-full border border-neon-cyan/20" />
            <div className="absolute inset-[-30px] rounded-full border border-dashed border-white/[0.06]" />
            <div className="text-center">
              <BrandMark className="mx-auto h-12 w-12" />
              <div className="mt-2 font-display text-[10px] font-semibold tracking-[0.2em] text-white/85">
                CLOCK MASTER
              </div>
              <div className="mt-1 text-[8px] uppercase tracking-[0.18em] text-neon-cyan/70">
                t = 0 · 128 BPM
              </div>
            </div>
          </div>
        </div>

        <GuestOrb
          className="left-[1%] top-[10%] sm:left-[3%]"
          color="#00F0FF"
          seat="01"
          zone="LEFT"
          delay="0s"
        />
        <GuestOrb
          className="right-[1%] top-[7%] sm:right-[3%]"
          color="#FF0055"
          seat="02"
          zone="RIGHT"
          delay="-2.2s"
        />
        <GuestOrb
          className="bottom-[10%] right-[7%] scale-90 sm:right-[10%]"
          color="#B6FF3C"
          seat="03"
          zone="WAVE"
          delay="-4.1s"
        />

        <div className="absolute bottom-4 left-4 right-4 flex items-center justify-between rounded-xl border border-white/[0.07] bg-black/40 px-3 py-2 backdrop-blur">
          <div className="flex items-center gap-2">
            <UsersIcon className="h-3.5 w-3.5 text-neon-cyan" />
            <span className="text-[9px] uppercase tracking-[0.16em] text-white/50">3 nodes locked</span>
          </div>
          <div className="flex items-center gap-3">
            <span className="text-[9px] uppercase tracking-[0.14em] text-white/25">RTT 4.1</span>
            <span className="text-[9px] uppercase tracking-[0.14em] text-neon-cyan">SYNC ±0.4</span>
          </div>
        </div>
      </div>
    </div>
  )
}

export default function Landing() {
  const navigate = useNavigate()
  const [code, setCode] = useState('')
  const [error, setError] = useState<string | null>(null)

  const join = () => {
    if (!isValidRoomCode(code)) {
      setError('Enter the 4-character room code')
      return
    }
    navigate(`/join/${code}`)
  }

  return (
    <div className="relative min-h-screen overflow-hidden bg-obsidian">
      <Backdrop variant="landing" />
      <PointerSpotlight />

      <header className="relative z-20 mx-auto flex w-full max-w-7xl items-center justify-between gap-4 px-5 py-5 sm:px-8">
        <Brand />
        <nav className="hidden items-center gap-7 lg:flex">
          <a href="#how" className="nav-link">
            Protocol
          </a>
          <a href="#modes" className="nav-link">
            Light modes
          </a>
          <a href="#system" className="nav-link">
            System
          </a>
        </nav>
        <div className="flex items-center gap-3">
          <div className="hidden items-center gap-2 md:flex">
            <StatusDot tone="lime" pulse />
            <span className="font-mono text-[8px] uppercase tracking-[0.16em] text-white/35">
              Browser-native
            </span>
          </div>
          <a
            href={SOURCE_URL}
            target="_blank"
            rel="noreferrer"
            className="hidden font-mono text-[9px] uppercase tracking-[0.14em] text-white/35 transition hover:text-white/75 sm:inline-flex"
          >
            Source ↗
          </a>
          <Link
            to="/demo"
            className="group inline-flex items-center gap-2 rounded-xl border border-white/12 bg-white/[0.04] px-3 py-2 font-mono text-[9px] uppercase tracking-[0.14em] text-white/65 transition hover:border-neon-cyan/35 hover:bg-neon-cyan/[0.06] hover:text-white"
          >
            <span className="h-1.5 w-1.5 rounded-full bg-neon-lime shadow-[0_0_8px_rgba(182,255,60,.9)]" />
            Live demo
            <ArrowRightIcon className="h-3 w-3 transition-transform group-hover:translate-x-0.5" />
          </Link>
        </div>
      </header>

      <main className="relative z-10 mx-auto w-full max-w-7xl px-5 pb-24 sm:px-8">
        <section className="grid items-center gap-14 pb-16 pt-8 lg:grid-cols-[1.05fr_.95fr] lg:gap-12 lg:pt-16">
          <div className="animate-slide-up">
            <div className="inline-flex items-center gap-2 rounded-full border border-neon-cyan/20 bg-neon-cyan/[0.05] px-3 py-1.5 shadow-[0_0_30px_-12px_rgba(0,240,255,.65)]">
              <span className="h-1.5 w-1.5 rounded-full bg-neon-cyan shadow-[0_0_12px_rgba(0,240,255,.9)]" />
              <span className="font-mono text-[9px] uppercase tracking-[0.22em] text-neon-cyan/80">
                Distributed show protocol · sub-15 ms
              </span>
              <span className="rounded-full border border-neon-cyan/20 px-1.5 py-0.5 font-mono text-[7px] uppercase tracking-[0.12em] text-neon-cyan/55">
                v1
              </span>
            </div>

            <h1 className="mt-7 font-display text-[3rem] font-bold leading-[0.91] tracking-[-0.045em] text-white sm:text-6xl xl:text-[5.1rem]">
              One room.
              <br />
              Every phone.
              <br />
              <span className="relative bg-gradient-to-r from-neon-cyan via-[#9efaff] to-neon-magenta bg-clip-text text-transparent">
                One stage.
                <span className="absolute -inset-x-2 bottom-1 -z-10 h-8 bg-[radial-gradient(ellipse_at_30%_50%,rgba(0,240,255,.18),transparent_70%)] blur-2xl" />
              </span>
            </h1>

            <p className="mt-7 max-w-xl text-[13px] leading-7 text-white/48 sm:text-[15px] sm:leading-8">
              CrowdSync turns a room full of smartphones into a sample-locked speaker array and a
              seat-mapped LED light show. Scan once, hit play, and let the whole room move on the
              same millisecond.
            </p>

            <div className="mt-9 flex flex-col gap-3 sm:flex-row sm:items-center">
              <button
                type="button"
                onClick={() => navigate(`/host/${generateRoomCode()}`)}
                className="btn-solid-cyan group h-14 flex-1 !px-6 text-[11px] shadow-[0_0_60px_-18px_rgba(0,240,255,.9)] sm:flex-none sm:min-w-[216px]"
                data-testid="host-button"
              >
                Host a show
                <ArrowRightIcon className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
              </button>

              <form
                className="flex h-14 flex-1 items-stretch gap-2 sm:flex-none"
                onSubmit={(event) => {
                  event.preventDefault()
                  join()
                }}
              >
                <input
                  value={code}
                  onChange={(event) => {
                    setCode(normalizeRoomCode(event.target.value))
                    setError(null)
                  }}
                  placeholder="CODE"
                  maxLength={4}
                  inputMode="text"
                  autoCapitalize="characters"
                  autoComplete="off"
                  aria-label="4 character room code"
                  className="w-[118px] rounded-xl border border-white/12 bg-white/[0.035] px-3 text-center font-display text-lg font-semibold uppercase tracking-[0.32em] text-white outline-none transition placeholder:text-[10px] placeholder:tracking-[0.2em] placeholder:text-white/25 focus:border-neon-magenta/60 focus:bg-neon-magenta/[0.04] focus:shadow-[0_0_30px_-12px_rgba(255,0,85,.7)]"
                  data-testid="join-code-input"
                />
                <button type="submit" className="btn-magenta !px-5 text-[10px]" data-testid="join-button">
                  Join room
                </button>
              </form>
            </div>
            {error && (
              <p className="mt-3 text-[10px] uppercase tracking-[0.14em] text-neon-amber">{error}</p>
            )}

            <div className="mt-7 flex flex-wrap items-center gap-x-6 gap-y-2">
              {['No app install', 'No accounts', 'No paid APIs'].map((item) => (
                <div key={item} className="flex items-center gap-2">
                  <span className="flex h-4 w-4 items-center justify-center rounded-full border border-neon-lime/25 bg-neon-lime/[0.06] text-[8px] text-neon-lime">
                    ✓
                  </span>
                  <span className="font-mono text-[9px] uppercase tracking-[0.14em] text-white/35">{item}</span>
                </div>
              ))}
            </div>

            <button
              type="button"
              onClick={() => navigate('/demo')}
              className="group mt-9 flex w-full items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.025] p-3 text-left transition hover:border-neon-amber/30 hover:bg-neon-amber/[0.045] sm:w-auto sm:min-w-[360px]"
              data-testid="demo-button"
            >
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-neon-amber/25 bg-neon-amber/[0.08] text-neon-amber shadow-[0_0_28px_-12px_rgba(255,184,0,.8)]">
                <BoltIcon className="h-4 w-4" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block font-display text-[11px] font-semibold tracking-[0.04em] text-white/80">
                  Launch the 4-node simulator
                </span>
                <span className="mt-0.5 block font-mono text-[8px] uppercase tracking-[0.12em] text-white/25">
                  1 host + 3 guests · auto-arms live
                </span>
              </span>
              <ArrowRightIcon className="h-4 w-4 shrink-0 text-white/25 transition-transform group-hover:translate-x-0.5 group-hover:text-neon-amber" />
            </button>
          </div>

          <div className="animate-slide-up" style={{ animationDelay: '120ms' }}>
            <SwarmVisual />
          </div>
        </section>

        <TickerBand />

        <section className="relative mt-8 grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-white/[0.07] bg-white/[0.055] shadow-[0_30px_80px_-55px_rgba(0,240,255,.35)] sm:grid-cols-4">
          <div className="pointer-events-none absolute inset-x-[10%] top-0 z-10 h-px animated-hairline opacity-50" />
          {STATS.map((stat, index) => (
            <div
              key={stat.label}
              className="group relative bg-[#090B13]/95 px-5 py-6 transition hover:bg-[#0B0E18]"
            >
              <span className="pointer-events-none absolute left-0 top-5 hidden h-8 w-px bg-gradient-to-b from-transparent via-white/15 to-transparent sm:block" style={{ display: index === 0 ? 'none' : undefined }} />
              <div className="flex items-baseline gap-1.5">
                <span className="numeric font-display text-3xl font-semibold tracking-[-0.02em] text-white/92">
                  {stat.value}
                </span>
                <span className="font-mono text-[9px] uppercase tracking-[0.16em] text-neon-cyan/65">
                  {stat.unit}
                </span>
              </div>
              <div className="mt-2 font-mono text-[8px] uppercase tracking-[0.15em] text-white/25">
                {stat.label}
              </div>
              <span className="mt-3 block h-px w-7 bg-gradient-to-r from-neon-cyan/60 to-transparent opacity-60 transition-all group-hover:w-12" />
            </div>
          ))}
        </section>

        <section id="how" className="reveal mt-24 scroll-mt-24">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <div className="flex items-center gap-2">
                <span className="h-1 w-6 rounded-full bg-gradient-to-r from-neon-cyan to-transparent" />
                <span className="telemetry text-neon-cyan/70">Three moves · zero friction</span>
              </div>
              <h2 className="mt-3 max-w-2xl font-display text-3xl font-semibold leading-[1.05] tracking-[-0.035em] text-white sm:text-4xl">
                From QR to room-shaking in seconds.
              </h2>
            </div>
            <div className="hidden items-center gap-2 sm:flex">
              <span className="telemetry">Protocol</span>
              <span className="rounded-md border border-white/10 bg-white/[0.025] px-2 py-1 font-mono text-[9px] tracking-[0.12em] text-white/45">
                WebRTC + BroadcastChannel
              </span>
            </div>
          </div>

          <div className="mt-8 grid gap-4 md:grid-cols-3">
            {STEPS.map((step, index) => {
              const Icon = step.icon
              const accents = ['#00F0FF', '#FF0055', '#B6FF3C']
              return (
                <div
                  key={step.index}
                  className="glass-panel group relative overflow-hidden p-5 transition duration-300 hover:-translate-y-1 hover:border-white/15 hover:shadow-[0_30px_60px_-40px_rgba(0,240,255,.6)]"
                >
                  <span
                    className="pointer-events-none absolute inset-x-0 top-0 h-px opacity-60"
                    style={{ background: `linear-gradient(90deg, ${accents[index]}, transparent 65%)` }}
                  />
                  <span
                    className="pointer-events-none absolute -right-12 -top-12 h-32 w-32 rounded-full opacity-0 blur-2xl transition-opacity duration-300 group-hover:opacity-30"
                    style={{ backgroundColor: accents[index] }}
                  />
                  <div className="relative flex items-center justify-between">
                    <span className="numeric font-mono text-[10px] tracking-[0.2em] text-white/22">{step.index}</span>
                    <span
                      className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/10 bg-black/30 transition group-hover:border-white/20"
                      style={{ color: accents[index] }}
                    >
                      <Icon className="h-4 w-4" />
                    </span>
                  </div>
                  <div className="relative mt-7 flex gap-1">
                    {[0.18, 0.34, 0.5, 0.34, 0.18].map((opacity, barIndex) => (
                      <span
                        key={barIndex}
                        className="h-5 w-1 rounded-full transition-all duration-300 group-hover:h-7"
                        style={{
                          backgroundColor: accents[index],
                          opacity,
                          transitionDelay: `${barIndex * 20}ms`,
                        }}
                      />
                    ))}
                  </div>
                  <h3 className="relative mt-5 font-display text-lg font-semibold tracking-[-0.01em] text-white/90">
                    {step.title}
                  </h3>
                  <p className="relative mt-2 text-[11px] leading-6 text-white/38">{step.body}</p>
                </div>
              )
            })}
          </div>
        </section>

        <section id="modes" className="reveal mt-24 scroll-mt-24">
          <div className="flex flex-wrap items-end justify-between gap-5">
            <div className="max-w-2xl">
              <div className="flex items-center gap-2">
                <span className="h-1 w-6 rounded-full bg-gradient-to-r from-neon-magenta to-transparent" />
                <span className="telemetry text-neon-magenta/80">Pixel-mapped output</span>
              </div>
              <h2 className="mt-3 font-display text-3xl font-semibold leading-[1.05] tracking-[-0.035em] text-white sm:text-4xl">
                Six ways to set the room on fire.
              </h2>
            </div>
            <p className="max-w-sm text-[11px] leading-6 text-white/35">
              Every mode is rendered locally from the synchronized clock. No video stream, no
              pixel data over the wire — just identical math on every screen.
            </p>
          </div>
          <div className="mt-8">
            <ModeGallery />
          </div>
        </section>

        <section id="system" className="reveal relative mt-24 scroll-mt-24 overflow-hidden rounded-[30px] border border-white/[0.07] bg-[#080A12]/70 px-5 py-10 sm:px-9 sm:py-12">
          <div className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-neon-cyan/[0.08] blur-3xl" />
          <div className="pointer-events-none absolute -bottom-24 left-1/4 h-64 w-64 rounded-full bg-neon-magenta/[0.07] blur-3xl" />
          <div className="relative grid gap-10 lg:grid-cols-[.82fr_1.18fr] lg:gap-14">
            <div>
              <div className="flex items-center gap-2">
                <span className="h-1 w-6 rounded-full bg-gradient-to-r from-neon-lime to-transparent" />
                <span className="telemetry text-neon-lime/75">Under the hood</span>
              </div>
              <h2 className="mt-3 max-w-md font-display text-3xl font-semibold leading-[1.06] tracking-[-0.035em] text-white sm:text-4xl">
                Built for the room,
                <br />
                not the cloud.
              </h2>
              <p className="mt-5 max-w-md text-[11px] leading-6 text-white/38">
                Clock sync, audio scheduling, and light rendering all happen on-device. The host
                only sends cue metadata and your uploaded track. There is no show server to scale,
                crash, or subscribe to.
              </p>
              <div className="mt-6 flex flex-wrap gap-2">
                {['MIT licensed', 'No accounts', 'No analytics', 'Static hosting'].map((tag) => (
                  <span
                    key={tag}
                    className="rounded-full border border-white/10 bg-white/[0.025] px-2.5 py-1 font-mono text-[8px] uppercase tracking-[0.12em] text-white/38"
                  >
                    {tag}
                  </span>
                ))}
              </div>
              <div className="mt-8 flex items-center gap-3">
                <span className="flex h-9 w-9 items-center justify-center rounded-full border border-neon-cyan/25 bg-neon-cyan/[0.06] text-neon-cyan">
                  <SparkIcon className="h-4 w-4" />
                </span>
                <div>
                  <div className="font-mono text-[8px] uppercase tracking-[0.14em] text-white/30">Field verified</div>
                  <div className="mt-0.5 text-[10px] text-white/55">
                    Sub-15 ms lock target · measured under 1 ms locally
                  </div>
                </div>
              </div>
            </div>

            <div className="grid gap-px overflow-hidden rounded-2xl border border-white/[0.07] bg-white/[0.055] sm:grid-cols-2">
              {TECH.map((tech) => {
                const Icon = tech.icon
                return (
                  <div
                    key={tech.label}
                    className="group relative bg-[#090B13] p-5 transition hover:bg-[#0C0F19]"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-[8px] uppercase tracking-[0.18em] text-white/25">
                        {tech.label}
                      </span>
                      <Icon className={`h-4 w-4 ${tech.tone} transition-transform duration-300 group-hover:scale-110`} />
                    </div>
                    <h3 className="mt-4 font-display text-[13px] font-semibold tracking-[0.01em] text-white/82">
                      {tech.title}
                    </h3>
                    <p className="mt-1.5 text-[10px] leading-5 text-white/30">{tech.detail}</p>
                  </div>
                )
              })}
            </div>
          </div>
        </section>

        <section className="reveal relative mt-24 overflow-hidden rounded-[30px] border border-neon-cyan/15 bg-[#080B13] px-6 py-10 sm:px-10 sm:py-12">
          <div className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-neon-cyan/10 blur-3xl" />
          <div className="pointer-events-none absolute -bottom-24 left-1/4 h-64 w-64 rounded-full bg-neon-magenta/10 blur-3xl" />
          <div className="pointer-events-none absolute inset-x-10 top-0 h-px animated-hairline opacity-70" />
          <div className="relative flex flex-col items-start justify-between gap-8 md:flex-row md:items-center">
            <div>
              <div className="flex items-center gap-2">
                <StatusDot tone="amber" pulse />
                <span className="font-mono text-[8px] uppercase tracking-[0.16em] text-neon-amber/70">
                  Stage is dark · nodes are waiting
                </span>
              </div>
              <h2 className="mt-3 max-w-xl font-display text-3xl font-semibold leading-[1.05] tracking-[-0.035em] text-white sm:text-4xl">
                Put a light rig and a speaker stack in every pocket.
              </h2>
              <p className="mt-3 max-w-xl text-[11px] leading-6 text-white/38">
                Host from a laptop. Guests scan the QR. Clock master keeps every node inside the
                same 15 ms window, re-locking every five seconds.
              </p>
            </div>
            <div className="flex shrink-0 flex-wrap gap-2">
              <button
                type="button"
                className="btn-solid-cyan h-12"
                onClick={() => navigate(`/host/${generateRoomCode()}`)}
              >
                Start a room
              </button>
              <Link to="/demo" className="btn-ghost h-12">
                Run the demo
              </Link>
            </div>
          </div>
        </section>
      </main>

      <footer className="relative z-10 border-t border-white/[0.06] bg-black/20">
        <div className="mx-auto w-full max-w-7xl px-5 py-9 sm:px-8">
          <div className="grid gap-8 md:grid-cols-[1.3fr_1fr_1fr]">
            <div>
              <Brand />
              <p className="mt-4 max-w-sm text-[10px] leading-6 text-white/28">
                A synchronized light and sound array for any room with phones in it. Open source,
                zero-backend, and built for the web platform.
              </p>
            </div>
            <div>
              <div className="telemetry">Explore</div>
              <div className="mt-3 flex flex-col gap-2">
                <Link to="/demo" className="footer-link">
                  Live 4-node simulator
                </Link>
                <a href="#modes" className="footer-link">
                  Light modes
                </a>
                <a href="#system" className="footer-link">
                  System internals
                </a>
              </div>
            </div>
            <div>
              <div className="telemetry">Open source</div>
              <div className="mt-3 flex flex-col gap-2">
                <a href={SOURCE_URL} target="_blank" rel="noreferrer" className="footer-link">
                  GitHub repository
                </a>
                <a href={`${SOURCE_URL}/blob/main/README.md`} target="_blank" rel="noreferrer" className="footer-link">
                  Readme
                </a>
                <a
                  href={`${SOURCE_URL}/blob/main/ARCHITECTURE.md`}
                  target="_blank"
                  rel="noreferrer"
                  className="footer-link"
                >
                  Architecture
                </a>
              </div>
            </div>
          </div>
          <div className="mt-8 flex flex-col gap-3 border-t border-white/[0.05] pt-5 sm:flex-row sm:items-center sm:justify-between">
            <p className="max-w-xl font-mono text-[8px] leading-5 tracking-[0.05em] text-white/20">
              Audio scheduling is local; transfers only move your uploaded track. Room codes are
              ephemeral capability tokens — share them only with the room.
            </p>
            <div className="flex items-center gap-3 font-mono text-[8px] uppercase tracking-[0.14em] text-white/25">
              <span className="flex items-center gap-1.5">
                <StatusDot tone="lime" />
                Engine ready
              </span>
              <span>/</span>
              <span>MIT</span>
            </div>
          </div>
        </div>
      </footer>
    </div>
  )
}
