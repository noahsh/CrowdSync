import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Backdrop } from '../components/Backdrop'
import { Brand } from '../components/Brand'
import { StatusDot } from '../components/ui'
import { formatAccuracy } from '../core/showMath'
import { appPath } from '../lib/params'
import {
  BoltIcon,
  PauseIcon,
  PlayIcon,
  SparkIcon,
  StopIcon,
  UsersIcon,
  WaveIcon,
} from '../components/icons'

interface SwarmTelemetry {
  nodes: number
  accuracyMs: number | null
  playing: boolean
  lightMode: string
  startAtMs: number
  hostNowMs: number
}

const ROOM = 'DEMO'

const SHELLS = [
  { seat: 1, label: 'GUEST 01', zone: 'ALL', color: '#00F0FF' },
  { seat: 2, label: 'GUEST 02', zone: 'LEFT', color: '#FF0055' },
  { seat: 3, label: 'GUEST 03', zone: 'RIGHT', color: '#B6FF3C' },
]

export default function Simulator() {
  const hostRef = useRef<HTMLIFrameElement>(null)
  const [generation, setGeneration] = useState(0)
  const [swarm, setSwarm] = useState<SwarmTelemetry | null>(null)
  const [autoStarted, setAutoStarted] = useState(false)

  const sendHost = useCallback((command: string, extra?: Record<string, unknown>) => {
    const win = hostRef.current?.contentWindow
    if (!win) return
    win.postMessage({ type: 'crowdsync:host', command, ...extra }, window.location.origin)
  }, [])

  useEffect(() => {
    let cancelled = false
    let sent = false
    const id = window.setInterval(() => {
      const win = hostRef.current?.contentWindow
      if (!win) return
      try {
        const debug = win.__CROWDSYNC__
        const snap = debug?.getSnapshot()
        if (!debug || !snap || snap.role !== 'host') return
        setSwarm({
          nodes: snap.nodes.length,
          accuracyMs: snap.avgAccuracyMs,
          playing: snap.show.playing,
          lightMode: snap.show.lightMode,
          startAtMs: snap.show.startAtMs,
          hostNowMs: debug.getClock().syncedNowMs,
        })
        if (!sent && snap.status === 'ready' && snap.nodes.length >= 3) {
          sent = true
          win.postMessage(
            { type: 'crowdsync:host', command: 'light', mode: 'color-wave' },
            window.location.origin,
          )
          window.setTimeout(() => {
            if (!cancelled) {
              win.postMessage(
                { type: 'crowdsync:host', command: 'play' },
                window.location.origin,
              )
            }
          }, 260)
          setAutoStarted(true)
        }
      } catch {
        // iframe not mounted yet — keep polling
      }
    }, 400)
    return () => {
      cancelled = true
      window.clearInterval(id)
    }
  }, [generation])

  const reset = () => {
    setSwarm(null)
    setAutoStarted(false)
    setGeneration((value) => value + 1)
  }

  const armed = swarm?.playing === true && swarm.startAtMs > swarm.hostNowMs
  const statusLabel = swarm
    ? armed
      ? 'SHOW ARMED'
      : swarm.playing
        ? 'SHOW LIVE'
        : swarm.nodes >= 3
          ? 'SWARM LOCKED'
          : 'CONNECTING'
    : 'BOOTING'

  return (
    <div className="relative flex min-h-[100dvh] flex-col overflow-hidden bg-obsidian text-white lg:h-[100dvh]">
      <Backdrop variant="simulator" />
      <header className="relative z-20 shrink-0 border-b border-white/[0.07] bg-[#06070c]/88 backdrop-blur-2xl">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-3 px-3 py-3 sm:px-5">
          <Brand to="/" compact />
          <span className="hidden h-8 w-px bg-white/10 sm:block" />
          <div>
            <div className="flex items-center gap-2">
              <span className="telemetry text-neon-cyan/65">Live 4-node simulator</span>
              <span className="rounded border border-white/10 px-1.5 py-0.5 text-[7px] uppercase tracking-[0.12em] text-white/30">
                {ROOM}
              </span>
            </div>
            <div className="mt-1 flex items-center gap-2 text-[10px] uppercase tracking-[0.12em] text-white/55">
              <StatusDot
                tone={swarm?.playing ? (armed ? 'amber' : 'cyan') : swarm && swarm.nodes >= 3 ? 'lime' : 'amber'}
                pulse
              />
              {statusLabel}
              <span className="text-white/15">·</span>
              <span className="numeric">{swarm?.nodes ?? 0}/3 nodes</span>
              {swarm && (
                <>
                  <span className="text-white/15">·</span>
                  <span className="numeric text-neon-cyan/80">
                    ±{formatAccuracy(swarm.accuracyMs)}ms
                  </span>
                  <span className="text-white/15">·</span>
                  <span className="rounded border border-white/10 bg-black/25 px-1.5 py-0.5 font-mono text-[7px] uppercase tracking-[0.1em] text-white/35">
                    {swarm.lightMode}
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="ml-auto flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => sendHost('play')}
              className="btn-solid-cyan !px-3 !py-2 !text-[9px]"
            >
              <PlayIcon className="h-3.5 w-3.5" /> Run show
            </button>
            <button
              type="button"
              onClick={() => sendHost('light', { mode: 'color-wave' })}
              className={`btn-ghost !px-2.5 !py-2 !text-[9px] ${
                swarm?.lightMode === 'color-wave'
                  ? '!border-neon-cyan/45 !bg-neon-cyan/[0.09] text-neon-cyan'
                  : 'text-white/45'
              }`}
            >
              <WaveIcon className="h-3.5 w-3.5" /> Wave
            </button>
            <button
              type="button"
              onClick={() => sendHost('light', { mode: 'beat-strobe' })}
              className={`btn-ghost !px-2.5 !py-2 !text-[9px] ${
                swarm?.lightMode === 'beat-strobe'
                  ? '!border-white/30 !bg-white/[0.08] text-white'
                  : 'text-white/45'
              }`}
            >
              <BoltIcon className="h-3.5 w-3.5" /> Strobe
            </button>
            <button
              type="button"
              onClick={() => sendHost('light', { mode: 'blackout' })}
              className={`btn-ghost !px-2.5 !py-2 !text-[9px] ${
                swarm?.lightMode === 'blackout'
                  ? '!border-white/25 !bg-white/[0.06] text-white/80'
                  : 'text-white/45'
              }`}
            >
              <StopIcon className="h-3.5 w-3.5" /> Blackout
            </button>
            <button
              type="button"
              onClick={() => sendHost('pause')}
              className="btn-ghost !px-2.5 !py-2 !text-[9px]"
              aria-label="Pause show"
            >
              <PauseIcon className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={reset}
              className="btn-ghost !px-2.5 !py-2 !text-[9px] text-neon-amber/80"
              title="Restart every frame"
            >
              <SparkIcon className="h-3.5 w-3.5" /> Reset
            </button>
            <Link to="/" className="btn-ghost !px-2.5 !py-2 !text-[9px]">
              Exit
            </Link>
          </div>
        </div>
      </header>

      <div className="relative z-10 flex shrink-0 items-center justify-center gap-2 border-b border-white/[0.05] bg-black/20 px-4 py-1.5 text-[8px] uppercase tracking-[0.12em] text-white/28">
        <UsersIcon className="h-3 w-3 text-neon-cyan/50" />
        One real host console + three real guest nodes over BroadcastChannel
        <span className="hidden text-white/15 sm:inline">·</span>
        <span className="hidden text-white/20 sm:inline">
          autoplay may mute sim audio — visuals stay synchronized
        </span>
      </div>

      <main className="relative z-10 flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3 lg:overflow-hidden">
        <section className="relative flex min-h-[430px] flex-[1.12] flex-col overflow-hidden rounded-2xl border border-white/[0.09] bg-[#080A12] shadow-panel lg:min-h-0">
          <div className="pointer-events-none absolute inset-x-14 top-0 z-10 h-px animated-hairline opacity-50" />
          <div className="flex shrink-0 items-center justify-between border-b border-white/[0.06] bg-black/25 px-3 py-2">
            <div className="flex items-center gap-2">
              <StatusDot tone="cyan" pulse />
              <span className="text-[9px] font-semibold uppercase tracking-[0.16em] text-white/70">
                Host / clock master
              </span>
            </div>
            <div className="flex items-center gap-2 text-[8px] uppercase tracking-[0.1em] text-white/25">
              <span className="numeric">room {ROOM}</span>
              <span>{autoStarted ? 'auto-armed' : 'manual'}</span>
            </div>
          </div>
          <iframe
            key={`host-${generation}`}
            ref={hostRef}
            title="CrowdSync host console simulator"
            src={appPath(`/host/${ROOM}?embed=1&transport=local`)}
            className="min-h-0 w-full flex-1 bg-obsidian"
            allow="autoplay"
          />
        </section>

        <section className="grid shrink-0 grid-cols-1 gap-3 md:grid-cols-3 lg:min-h-0 lg:flex-[0.88]">
          {SHELLS.map((shell) => (
            <div
              key={`${shell.seat}-${generation}`}
              className="flex min-h-[300px] flex-col overflow-hidden rounded-2xl border bg-black shadow-panel md:min-h-[250px] lg:min-h-0"
              style={{
                borderColor: `${shell.color}30`,
                boxShadow: `0 30px 80px -60px ${shell.color}, inset 0 1px 0 rgba(255,255,255,.04)`,
              }}
            >
              <div className="relative flex shrink-0 items-center justify-between border-b border-white/[0.06] bg-black/35 px-2.5 py-1.5">
                <span
                  className="pointer-events-none absolute inset-x-0 top-0 h-px opacity-60"
                  style={{ background: `linear-gradient(90deg, ${shell.color}, transparent 70%)` }}
                />
                <div className="flex items-center gap-1.5">
                  <span
                    className="h-1.5 w-1.5 rounded-full"
                    style={{ backgroundColor: shell.color, boxShadow: `0 0 8px ${shell.color}` }}
                  />
                  <span className="font-mono text-[8px] font-semibold uppercase tracking-[0.14em] text-white/65">
                    {shell.label}
                  </span>
                </div>
                <span className="font-mono text-[7px] uppercase tracking-[0.12em] text-white/25">
                  seat #{String(shell.seat).padStart(2, '0')} · {shell.zone}
                </span>
              </div>
              <iframe
                key={`guest-${shell.seat}-${generation}`}
                title={`${shell.label} CrowdSync node`}
                src={appPath(`/join/${ROOM}?embed=1&sim=1&transport=local&seat=${shell.seat}`)}
                className="min-h-0 w-full flex-1 bg-black"
                allow="autoplay; fullscreen"
              />
            </div>
          ))}
        </section>
      </main>
    </div>
  )
}
