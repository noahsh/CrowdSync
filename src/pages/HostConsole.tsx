import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from 'react'
import { Link, Navigate, useParams } from 'react-router-dom'
import { QRCodeSVG } from 'qrcode.react'
import { SYNTH_PRESETS } from '../core/audioEngine'
import { formatBytes } from '../core/base64'
import type { HostSession } from '../core/hostSession'
import { formatAccuracy, getBeatGrid, previewNodeColor } from '../core/showMath'
import {
  BPM_MAX,
  BPM_MIN,
  LIGHT_MODES,
  PALETTES,
  SYNC_TARGET_MS,
  type LightMode,
  type NodeInfo,
  type ShowState,
  type TransportMode,
  type Zone,
} from '../core/types'
import { useHostSession, useNow } from '../state/sessions'
import { parseTransportMode, readRoomId } from '../lib/params'
import { SOURCE_URL } from '../lib/links'
import { Backdrop } from '../components/Backdrop'
import { BeatDial } from '../components/BeatDial'
import { Brand } from '../components/Brand'
import { QRCodeModal } from '../components/QRCodeModal'
import { SpatialField } from '../components/SpatialField'
import { SpectrumVisualizer } from '../components/SpectrumVisualizer'
import { AccuracyBadge, Metric, Panel, StatusDot, ZoneButtons, ZonePill } from '../components/ui'
import {
  BoltIcon,
  CheckIcon,
  CopyIcon,
  PauseIcon,
  PlayIcon,
  QrIcon,
  SignalIcon,
  SparkIcon,
  StopIcon,
  TorchIcon,
  UploadIcon,
  UsersIcon,
  VolumeIcon,
  WarningIcon,
  WaveIcon,
} from '../components/icons'

const MODE_ICONS = {
  'beat-strobe': BoltIcon,
  'color-wave': WaveIcon,
  'audio-reactive': SignalIcon,
  'rainbow-pulse': SparkIcon,
  torch: TorchIcon,
  blackout: StopIcon,
} as const

const LOG_TONES: Record<string, string> = {
  info: 'text-white/45',
  warn: 'text-neon-amber/85',
  error: 'text-neon-magenta/90',
  cue: 'text-neon-cyan/90',
}

function durationLabel(ms: number | undefined): string {
  if (!ms || ms <= 0) return 'live'
  const total = Math.round(ms / 1000)
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
}

function HostCommandListener({ session, enabled }: { session: HostSession; enabled: boolean }) {
  useEffect(() => {
    if (!enabled) return
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return
      const data = event.data as {
        type?: string
        command?: string
        mode?: string
        palette?: unknown
      } | null
      if (!data || data.type !== 'crowdsync:host') return
      switch (data.command) {
        case 'play':
          session.play()
          break
        case 'pause':
          session.pause()
          break
        case 'stop':
          session.stopShow()
          break
        case 'light': {
          if (typeof data.mode === 'string') {
            const mode = LIGHT_MODES.find((item) => item.id === data.mode)
            if (mode) session.setLightMode(mode.id)
          }
          break
        }
        default:
          break
      }
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [enabled, session])
  return null
}

function BeatDots({ beat, live }: { beat: number; live: boolean }) {
  return (
    <div className="flex items-center gap-1">
      {[0, 1, 2, 3].map((index) => (
        <span
          key={index}
          className={`h-1.5 rounded-full transition-all duration-100 ${
            live && index === beat
              ? 'w-5 bg-neon-cyan shadow-[0_0_12px_rgba(0,240,255,.85)]'
              : 'w-3 bg-white/10'
          }`}
        />
      ))}
    </div>
  )
}

function ModeSwatch({ mode, palette }: { mode: LightMode; palette: string[] }) {
  const colors = palette.length > 0 ? palette : ['#00F0FF', '#FF0055', '#8B5CFF']
  const stops = colors.map((color, index) => `${color} ${(index / Math.max(1, colors.length - 1)) * 100}%`).join(', ')

  if (mode === 'audio-reactive') {
    const heights = [0.35, 0.65, 0.44, 0.92, 0.58, 1, 0.5, 0.8, 0.38, 0.7, 0.9, 0.46]
    return (
      <div className="flex h-5 items-end gap-[2px] overflow-hidden rounded-md border border-white/10 bg-black/40 px-1.5 py-1" aria-hidden="true">
        {heights.map((height, index) => (
          <span
            key={index}
            className="flex-1 rounded-sm"
            style={{
              height: `${height * 100}%`,
              backgroundColor: colors[index % colors.length],
              opacity: 0.45 + height * 0.55,
            }}
          />
        ))}
      </div>
    )
  }

  let background = ''
  let overlay = ''
  if (mode === 'beat-strobe') {
    background = 'repeating-linear-gradient(90deg, #FFFFFF 0 2px, transparent 2px 9px), #05060B'
    overlay = 'linear-gradient(90deg, transparent, rgba(255,255,255,.22), transparent)'
  } else if (mode === 'color-wave') {
    background = `linear-gradient(90deg, ${stops})`
    overlay = 'linear-gradient(180deg, rgba(255,255,255,.22), transparent 55%, rgba(0,0,0,.4))'
  } else if (mode === 'rainbow-pulse') {
    background = 'conic-gradient(from 210deg, #00F0FF, #B6FF3C, #FFB800, #FF0055, #8B5CFF, #00F0FF)'
    overlay = 'radial-gradient(circle at 50% 50%, transparent 10%, rgba(0,0,0,.5) 100%)'
  } else if (mode === 'torch') {
    background = 'radial-gradient(circle at 50% 35%, #FFF8E7, #FFB800 45%, #4A2600 100%)'
    overlay = 'linear-gradient(90deg, transparent, rgba(255,255,255,.5), transparent)'
  } else {
    background = 'linear-gradient(90deg, #030409, #090B12 50%, #030409)'
    overlay = 'radial-gradient(circle at 50% 50%, rgba(255,255,255,.09), transparent 70%)'
  }

  return (
    <div
      className="relative h-5 overflow-hidden rounded-md border border-white/10"
      style={{ background }}
      aria-hidden="true"
    >
      <span className="absolute inset-0" style={{ background: overlay }} />
      {mode === 'beat-strobe' && (
        <span className="absolute inset-y-0 left-[28%] w-[2px] bg-white shadow-[0_0_10px_#fff]" />
      )}
    </div>
  )
}

function NodeCard({
  node,
  show,
  now,
  onZone,
}: {
  node: NodeInfo
  show: ShowState
  now: number
  onZone: (zone: Zone) => void
}) {
  const computed = previewNodeColor(show, node.seatIndex, now)
  const timeBasedPreview =
    show.playing &&
    (show.lightMode === 'color-wave' ||
      show.lightMode === 'beat-strobe' ||
      show.lightMode === 'rainbow-pulse' ||
      show.lightMode === 'torch')
  const color = timeBasedPreview ? computed : node.lightColor
  const accuracy = node.accuracyMs >= 0 ? node.accuracyMs : null
  const tone = !node.audioUnlocked ? 'amber' : accuracy !== null && accuracy <= SYNC_TARGET_MS ? 'lime' : 'magenta'

  return (
    <article
      className="group relative rounded-xl border border-white/[0.07] bg-white/[0.022] p-3 transition hover:border-white/15 hover:bg-white/[0.035]"
      data-testid="node-card"
      data-seat={node.seatIndex}
      data-zone={node.zone}
      data-node-id={node.nodeId}
    >
      <span
        className="pointer-events-none absolute inset-x-0 top-0 h-px opacity-80"
        style={{ background: `linear-gradient(90deg, ${color}, transparent 66%)` }}
      />
      <div className="flex items-start gap-3">
        <div
          className="relative h-12 w-12 shrink-0 overflow-hidden rounded-lg border border-white/20"
          style={{
            backgroundColor: color,
            boxShadow: `0 0 26px -6px ${color}, inset 0 0 18px rgba(255,255,255,.16)`,
          }}
          title={`Live screen color ${color}`}
        >
          <span className="absolute inset-0 bg-[linear-gradient(135deg,rgba(255,255,255,.38),transparent_55%)]" />
          <span className="absolute bottom-1 left-1 rounded bg-black/55 px-1 py-0.5 text-[7px] font-semibold tracking-[0.1em] text-white/75">
            {String(node.seatIndex).padStart(2, '0')}
          </span>
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <span className="font-display text-sm font-bold tracking-[0.06em] text-white/90">
                SEAT #{String(node.seatIndex).padStart(2, '0')}
              </span>
              <span className="truncate text-[9px] tracking-[0.06em] text-white/28">{node.label}</span>
            </div>
            <ZonePill zone={node.zone} />
          </div>

          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[9px] tracking-[0.06em] text-white/35">
            <span className="numeric">
              RTT <span className="text-white/65">{node.rttMs >= 0 ? node.rttMs.toFixed(1) : '—'}</span> ms
            </span>
            <span className="numeric">
              LOCK{' '}
              <span className={accuracy !== null && accuracy <= SYNC_TARGET_MS ? 'text-neon-cyan' : 'text-neon-amber'}>
                ±{formatAccuracy(accuracy)}
              </span>{' '}
              ms
            </span>
            <span className="inline-flex items-center gap-1">
              <StatusDot tone={tone} pulse={node.audioUnlocked} />
              {node.audioUnlocked ? (node.audioReady ? 'AUDIO READY' : 'AUDIO LIVE') : 'AUDIO LOCKED'}
            </span>
            <span className="rounded border border-white/10 px-1 py-0.5 text-[8px] uppercase tracking-[0.12em] text-white/28">
              {node.connectedVia}
            </span>
          </div>
        </div>
      </div>

      <div className="mt-3 flex items-center justify-between gap-2 border-t border-white/[0.05] pt-2">
        <span className="text-[8px] uppercase tracking-[0.14em] text-white/20">Tap to reassign</span>
        <ZoneButtons
          value={node.zone}
          onChange={onZone}
          testIdPrefix={`node-${node.seatIndex}-zone`}
        />
      </div>
    </article>
  )
}

function HostConsole({ roomId, transport, embed }: { roomId: string; transport: TransportMode; embed: boolean }) {
  const { session, snapshot } = useHostSession(roomId, transport)
  const now = useNow(200)
  const { show, nodes, audio } = snapshot
  const [qrOpen, setQrOpen] = useState(false)
  const [copied, setCopied] = useState(false)
  const [dragActive, setDragActive] = useState(false)
  const [uploadNote, setUploadNote] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 1800)
    return () => clearTimeout(timer)
  }, [copied])

  const transfer = audio.transfer
  const activeTransfer = transfer?.trackId === show.track.id ? transfer : null
  const isUpload = show.track.kind === 'upload'
  const remainingMs = show.playing ? Math.max(0, show.startAtMs - now) : 0
  const armed = show.playing && remainingMs > 0
  const live = show.playing && show.startAtMs > 0 && remainingMs <= 0
  const grid = getBeatGrid(show.startAtMs, show.bpm, now, show.playing)
  const rangePercent = ((show.bpm - BPM_MIN) / (BPM_MAX - BPM_MIN)) * 100
  const armedProgress = armed ? Math.min(100, (1 - remainingMs / 1500) * 100) : 0
  const activePreset =
    show.track.kind === 'synth' ? show.track.preset ?? show.track.id : ''
  const activePalette = PALETTES.find((palette) => palette.colors.join('|') === show.palette.join('|'))
  const swarmLocked =
    nodes.length > 0 &&
    snapshot.avgAccuracyMs !== null &&
    snapshot.avgAccuracyMs <= SYNC_TARGET_MS
  const preflight = [
    {
      key: 'clock',
      label: 'Clock master',
      detail: snapshot.status === 'ready' ? 'Host session online' : 'Booting host session',
      ok: snapshot.status === 'ready',
    },
    {
      key: 'swarm',
      label: 'Swarm lock',
      detail:
        nodes.length > 0
          ? `${nodes.length} node${nodes.length === 1 ? '' : 's'} · ±${formatAccuracy(snapshot.avgAccuracyMs)}ms`
          : 'No nodes connected',
      ok: swarmLocked,
    },
    {
      key: 'source',
      label: 'Audio source',
      detail: show.track.name,
      ok: audio.trackReady,
    },
    {
      key: 'output',
      label: 'Host output',
      detail: audio.unlocked ? 'Audio context live' : 'Enable host audio',
      ok: audio.unlocked,
    },
  ]
  const showReady = preflight.every((check) => check.ok)

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(snapshot.qrUrl)
      setCopied(true)
    } catch {
      setCopied(false)
    }
  }

  const uploadFile = async (file: File | undefined) => {
    if (!file) return
    setUploadNote(null)
    const result = await session.uploadTrack(file)
    setUploadNote(
      result.ok
        ? { tone: 'ok', text: `Track loaded · broadcasting to ${nodes.length} nodes` }
        : { tone: 'error', text: result.error ?? 'Upload failed' },
    )
  }

  const setPaletteColor = (index: number, color: string) => {
    const next = [...show.palette]
    while (next.length < 4) next.push(PALETTES[0].colors[next.length % PALETTES[0].colors.length])
    next[index] = color.toUpperCase()
    session.setPalette(next.slice(0, 4))
  }

  const transportBadge = (label: string, online: boolean) => (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[8px] uppercase tracking-[0.14em] ${
        online
          ? 'border-white/10 bg-white/[0.04] text-white/55'
          : 'border-white/[0.04] bg-transparent text-white/20'
      }`}
    >
      <StatusDot tone={online ? 'lime' : 'neutral'} />
      {label}
    </span>
  )

  return (
    <div
      className="relative min-h-screen bg-obsidian text-white"
      data-testid="host-root"
      data-status={snapshot.status}
      data-playing={show.playing ? 'true' : 'false'}
      data-light-mode={show.lightMode}
    >
      <Backdrop variant="host" />
      <HostCommandListener session={session} enabled={embed} />

      {!embed && (
      <header className="sticky top-0 z-30 border-b border-white/[0.07] bg-[#06070c]/85 backdrop-blur-2xl">
        <div className="relative mx-auto flex w-full max-w-[1560px] flex-wrap items-center gap-x-4 gap-y-3 px-4 py-3 sm:px-6">
          <Brand to="/" compact />
          <span className="hidden h-8 w-px bg-white/10 md:block" />

          <button
            type="button"
            onClick={() => setQrOpen(true)}
            className="group flex items-center gap-3 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-left transition hover:border-neon-cyan/45 hover:bg-neon-cyan/[0.06]"
            aria-label="Open room QR code"
          >
            <QrIcon className="h-4 w-4 text-neon-cyan" />
            <span>
              <span className="telemetry block">Room</span>
              <span
                className="block font-display text-base font-bold leading-tight tracking-[0.3em] text-neon-cyan"
                data-testid="host-room-code"
              >
                {roomId}
              </span>
            </span>
          </button>

          <div className="hidden items-center gap-2 lg:flex">
            <StatusDot tone={snapshot.status === 'ready' ? 'lime' : 'amber'} pulse />
            <div>
              <div className="telemetry">Clock master</div>
              <div className="text-[9px] uppercase tracking-[0.12em] text-white/45">
                Host {snapshot.nodeId.slice(-4).toUpperCase()} · v1
              </div>
            </div>
          </div>

          <div className="ml-auto flex flex-wrap items-center gap-2">
            <div
              className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2"
              data-testid="host-node-count"
            >
              <UsersIcon className="h-3.5 w-3.5 text-white/45" />
              <span className="numeric font-display text-base font-semibold text-white/90">
                {nodes.length}
              </span>
              <span className="telemetry">nodes</span>
            </div>

            <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-2.5 py-1.5">
              <span className="telemetry hidden sm:inline">Swarm lock</span>
              <AccuracyBadge
                accuracyMs={snapshot.avgAccuracyMs}
                compact
                testId="host-sync-accuracy"
                waitingLabel={nodes.length > 0 ? 'SYNCING' : 'NO NODES'}
              />
            </div>

            <div className="hidden items-center gap-1 xl:flex">
              {transportBadge('BC', snapshot.transportDetail.local)}
              {transportBadge('P2P', snapshot.transportDetail.p2p)}
            </div>

            {!embed && (
              <Link to="/demo" className="btn-ghost !px-3 !py-2 !text-[9px]">
                Sim
              </Link>
            )}
          </div>
        </div>
        <div className="animated-hairline absolute inset-x-0 bottom-0 h-px opacity-60" />
      </header>
      )}

      <main
        className={`relative z-10 mx-auto w-full max-w-[1560px] ${
          embed ? 'p-3' : 'px-4 py-5 sm:px-6 lg:py-6'
        }`}
      >
        <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1.55fr)_minmax(380px,1fr)]">
          <div className="grid min-w-0 gap-4">
            <Panel
              kicker="Master clock · 1500 ms lookahead"
              title="Transport & Audio Deck"
              className="glass-panel-cyan"
              actions={
                <div className="flex flex-wrap items-center justify-end gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-white/10 px-2 py-1 text-[8px] uppercase tracking-[0.12em] text-white/40">
                    <StatusDot tone={audio.unlocked ? 'lime' : 'amber'} pulse={audio.unlocked} />
                    {audio.unlocked ? 'Host audio live' : 'Host audio locked'}
                  </span>
                  {!audio.unlocked && (
                    <button
                      type="button"
                      onClick={() => void session.unlockAudio()}
                      className="rounded-full border border-neon-amber/30 px-2 py-1 text-[8px] uppercase tracking-[0.12em] text-neon-amber transition hover:bg-neon-amber/10"
                    >
                      Enable
                    </button>
                  )}
                </div>
              }
            >
              <div className="grid gap-4 lg:grid-cols-[auto_1fr]">
                <div className="flex items-stretch gap-2">
                  <button
                    type="button"
                    onClick={() => session.play()}
                    className="group flex h-[76px] items-center gap-3 rounded-xl border border-neon-cyan bg-neon-cyan px-5 text-[#031014] shadow-[0_0_50px_-14px_rgba(0,240,255,.9)] transition hover:bg-[#7bf8ff]"
                    data-testid="host-play"
                  >
                    <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#031014] text-neon-cyan">
                      <PlayIcon className="h-4 w-4" />
                    </span>
                    <span className="text-left">
                      <span className="block text-[11px] font-bold uppercase tracking-[0.14em]">
                        {show.playing ? 'Re-cue' : 'Play'} show
                      </span>
                      <span className="mt-0.5 block text-[8px] uppercase tracking-[0.12em] opacity-60">
                        {show.playing ? 'Rebase grid +1.5s' : 'Arm all nodes'}
                      </span>
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => session.pause()}
                    disabled={!show.playing}
                    className="btn-ghost h-[76px] w-[62px] !rounded-xl !px-0"
                    aria-label="Pause show"
                    title="Pause"
                  >
                    <PauseIcon className="h-5 w-5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => session.stopShow()}
                    className="btn-ghost h-[76px] w-[62px] !rounded-xl !px-0 text-neon-magenta/80 hover:border-neon-magenta/40"
                    aria-label="Stop show"
                    title="Stop"
                  >
                    <StopIcon className="h-5 w-5" />
                  </button>
                </div>

                <div className="rounded-xl border border-white/[0.07] bg-black/25 p-3">
                  <div className="flex items-center gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <div className="telemetry">Master tempo</div>
                          <div className="mt-0.5 flex items-baseline gap-1.5">
                            <span
                              className="numeric font-display text-3xl font-bold leading-none text-white/95"
                              data-testid="host-bpm"
                            >
                              {show.bpm}
                            </span>
                            <span className="text-[9px] uppercase tracking-[0.16em] text-white/30">BPM</span>
                          </div>
                        </div>
                        <div className="text-right">
                          <div className="telemetry">Transport</div>
                          <div
                            className={`mt-1 inline-flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.1em] ${
                              live ? 'text-neon-cyan' : armed ? 'text-neon-amber' : 'text-white/40'
                            }`}
                            data-testid="host-transport-state"
                          >
                            <StatusDot
                              tone={live ? 'cyan' : armed ? 'amber' : 'neutral'}
                              pulse={live || armed}
                            />
                            {live
                              ? `Live · bar ${grid.bar + 1}.${grid.beatInBar + 1}`
                              : armed
                                ? `Armed ${(remainingMs / 1000).toFixed(2)}s`
                                : 'Standby'}
                          </div>
                        </div>
                      </div>

                      <input
                        type="range"
                        min={BPM_MIN}
                        max={BPM_MAX}
                        step={1}
                        value={show.bpm}
                        onChange={(event) => session.setBpm(Number(event.target.value))}
                        className="range-track mt-3"
                        style={{ '--range-progress': `${rangePercent}%` } as CSSProperties}
                        aria-label="Master BPM"
                      />
                      <div className="mt-1.5 flex justify-between text-[8px] uppercase tracking-[0.12em] text-white/25">
                        <span>90</span>
                        <span>128 reference</span>
                        <span>160</span>
                      </div>
                    </div>
                    <div className="hidden shrink-0 flex-col items-center gap-1 sm:flex">
                      <BeatDial
                        bpm={show.bpm}
                        startAtMs={show.startAtMs}
                        playing={show.playing}
                        size={72}
                      />
                      <span className="font-mono text-[6px] uppercase tracking-[0.2em] text-white/22">
                        pulse
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              <div className="mt-3 grid gap-2 rounded-xl border border-white/[0.06] bg-black/20 px-3 py-2.5 sm:grid-cols-[1fr_auto] sm:items-center">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[9px] uppercase tracking-[0.1em] text-white/35">
                  <span className="inline-flex items-center gap-2 text-white/55">
                    <StatusDot tone={live ? 'cyan' : armed ? 'amber' : 'neutral'} pulse={live} />
                    {live ? 'Stage is live' : armed ? 'Future-locked cue' : 'Awaiting transport'}
                  </span>
                  <span className="numeric">
                    Bar <span className="text-white/65">{live ? grid.bar + 1 : '—'}</span> · Beat{' '}
                    <span className="text-white/65">{live ? grid.beatInBar + 1 : '—'}</span>
                  </span>
                  <span className="numeric">
                    Lead <span className="text-white/65">1500</span> ms
                  </span>
                  <span className="numeric">
                    Nodes <span className="text-white/65">{nodes.length}</span>
                  </span>
                  {armed && (
                    <span className="min-w-[110px] flex-1">
                      <span className="block h-1 overflow-hidden rounded-full bg-white/10">
                        <span
                          className="block h-full rounded-full bg-neon-amber transition-[width] duration-150"
                          style={{ width: `${armedProgress}%` }}
                        />
                      </span>
                    </span>
                  )}
                </div>
                <div className="flex items-center justify-end gap-2">
                  <BeatDots beat={grid.beatInBar} live={live} />
                  <span className="telemetry">Beat</span>
                </div>
              </div>

              <div className="spectrum-shell mt-2 h-[78px] w-full" data-testid="host-spectrum">
                <SpectrumVisualizer
                  session={session}
                  palette={show.palette}
                  active={audio.playing || armed}
                />
                <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-between px-3">
                  <div className="flex items-center gap-2">
                    <span className="relative flex h-1.5 w-1.5">
                      {audio.unlocked && (
                        <span className="absolute inset-0 animate-ping rounded-full bg-neon-cyan/50" />
                      )}
                      <span
                        className={`relative h-1.5 w-1.5 rounded-full ${
                          audio.unlocked ? 'bg-neon-cyan' : 'bg-white/25'
                        }`}
                      />
                    </span>
                    <span className="font-mono text-[7px] uppercase tracking-[0.18em] text-white/40">
                      Master output
                    </span>
                  </div>
                  <div className="flex items-center gap-3 font-mono text-[7px] uppercase tracking-[0.14em]">
                    <span className="hidden text-white/20 sm:inline">FFT 2048</span>
                    <span className={audio.unlocked ? 'text-neon-cyan/70' : 'text-neon-amber/70'}>
                      {audio.unlocked ? (live ? 'Live' : 'Standby') : 'Audio locked'}
                    </span>
                  </div>
                </div>
                <div className="pointer-events-none absolute inset-x-3 bottom-1.5 z-10 flex justify-between font-mono text-[6px] uppercase tracking-[0.08em] text-white/15">
                  <span>20 Hz</span>
                  <span>250</span>
                  <span>1 k</span>
                  <span>4 k</span>
                  <span>12 k</span>
                </div>
              </div>

              <div className="mt-4 grid gap-3 border-t border-white/[0.06] pt-4 md:grid-cols-[1.15fr_.85fr]">
                <div>
                  <div className="flex items-center justify-between">
                    <span className="telemetry">Synth engine · local DSP</span>
                    <span className="text-[8px] uppercase tracking-[0.14em] text-white/25">
                      Every node plays its own
                    </span>
                  </div>
                  <div className="mt-2 grid grid-cols-3 gap-1.5">
                    {SYNTH_PRESETS.map((preset) => {
                      const selected = activePreset === preset.id
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => session.setSynthTrack(preset.id)}
                          className={`rounded-lg border px-2 py-2 text-left transition ${
                            selected
                              ? 'border-neon-cyan/60 bg-neon-cyan/[0.09]'
                              : 'border-white/[0.08] bg-white/[0.02] hover:border-white/20 hover:bg-white/[0.04]'
                          }`}
                          title={preset.description}
                        >
                          <span
                            className={`block truncate text-[9px] font-semibold uppercase tracking-[0.08em] ${
                              selected ? 'text-neon-cyan' : 'text-white/70'
                            }`}
                          >
                            {preset.name}
                          </span>
                          <span className="mt-0.5 block text-[8px] uppercase tracking-[0.1em] text-white/25">
                            {preset.bpm} bpm
                          </span>
                        </button>
                      )
                    })}
                  </div>
                  <div className="mt-2 flex items-center justify-between gap-2 rounded-lg border border-white/[0.05] bg-black/20 px-2.5 py-1.5">
                    <span className="truncate text-[8px] uppercase tracking-[0.1em] text-white/30">
                      {isUpload ? `Uploaded · ${show.track.name}` : 'Synth loop · 2 bars · A minor'}
                    </span>
                    <button
                      type="button"
                      onClick={() => session.triggerSweepTest()}
                      className="shrink-0 text-[8px] uppercase tracking-[0.12em] text-neon-cyan/75 transition hover:text-neon-cyan"
                    >
                      Sweep test →
                    </button>
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between">
                    <span className="telemetry">Audio file · p2p transfer</span>
                    <span className="text-[8px] uppercase tracking-[0.14em] text-white/25">mp3 / wav</span>
                  </div>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="audio/mpeg,audio/wav,audio/mp3,.mp3,.wav"
                    className="hidden"
                    data-testid="host-file-input"
                    onChange={(event) => {
                      void uploadFile(event.target.files?.[0])
                      event.target.value = ''
                    }}
                  />
                  <div
                    className={`mt-2 flex min-h-[98px] flex-col justify-center rounded-xl border border-dashed px-3 py-2 transition ${
                      dragActive
                        ? 'border-neon-cyan/70 bg-neon-cyan/[0.08]'
                        : isUpload
                          ? 'border-white/12 bg-white/[0.025]'
                          : 'border-white/12 bg-black/20 hover:border-neon-cyan/35 hover:bg-white/[0.03]'
                    }`}
                    onDragOver={(event) => {
                      event.preventDefault()
                      setDragActive(true)
                    }}
                    onDragLeave={() => setDragActive(false)}
                    onDrop={(event) => {
                      event.preventDefault()
                      setDragActive(false)
                      void uploadFile(event.dataTransfer.files?.[0])
                    }}
                  >
                    {isUpload ? (
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="flex h-7 w-7 items-center justify-center rounded-md bg-neon-magenta/10 text-neon-magenta">
                            <VolumeIcon className="h-3.5 w-3.5" />
                          </span>
                          <div className="min-w-0">
                            <div className="truncate text-[10px] font-semibold text-white/80">
                              {show.track.name}
                            </div>
                            <div className="text-[8px] uppercase tracking-[0.1em] text-white/30">
                              {formatBytes(show.track.size ?? 0)} · {durationLabel(show.track.durationMs)} ·{' '}
                              {show.track.mime ?? 'audio'}
                            </div>
                          </div>
                        </div>
                        {activeTransfer && (
                          <div className="mt-2">
                            <div className="flex items-center justify-between text-[8px] uppercase tracking-[0.08em] text-white/35">
                              <span>{activeTransfer.active ? 'Sending' : 'Sent'} {activeTransfer.percent}%</span>
                              <span>
                                {activeTransfer.readyPeers}/{activeTransfer.totalPeers} ready
                              </span>
                            </div>
                            <div className="mt-1 h-1 overflow-hidden rounded-full bg-white/10">
                              <div
                                className="h-full rounded-full bg-gradient-to-r from-neon-cyan to-neon-magenta transition-[width]"
                                style={{ width: `${activeTransfer.percent}%` }}
                              />
                            </div>
                          </div>
                        )}
                        <button
                          type="button"
                          onClick={() => fileInputRef.current?.click()}
                          className="mt-1.5 text-[8px] uppercase tracking-[0.12em] text-neon-cyan/70 hover:text-neon-cyan"
                        >
                          Replace file
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="flex w-full items-center gap-3 text-left"
                      >
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-white/[0.03] text-neon-cyan">
                          <UploadIcon className="h-4 w-4" />
                        </span>
                        <span>
                          <span className="block text-[10px] font-semibold uppercase tracking-[0.1em] text-white/65">
                            Drop MP3 / WAV
                          </span>
                          <span className="mt-0.5 block text-[8px] uppercase tracking-[0.08em] text-white/28">
                            or click · max 12 MB · chunked to nodes
                          </span>
                        </span>
                      </button>
                    )}
                  </div>
                  {uploadNote && (
                    <div
                      className={`mt-1.5 flex items-start gap-1.5 text-[9px] ${
                        uploadNote.tone === 'error' ? 'text-neon-magenta' : 'text-neon-lime/80'
                      }`}
                    >
                      {uploadNote.tone === 'error' ? (
                        <WarningIcon className="mt-0.5 h-3 w-3 shrink-0" />
                      ) : (
                        <CheckIcon className="mt-0.5 h-3 w-3 shrink-0" />
                      )}
                      {uploadNote.text}
                    </div>
                  )}
                </div>
              </div>
            </Panel>

            <Panel
              kicker="Instant cue deck · pure local render"
              title="Light Show Matrix"
              actions={
                <span className="inline-flex items-center gap-1.5 rounded-full border border-white/10 px-2 py-1 text-[8px] uppercase tracking-[0.12em] text-white/45">
                  <StatusDot tone={show.lightMode === 'blackout' ? 'neutral' : 'cyan'} />
                  Active · {show.lightMode}
                </span>
              }
            >
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {LIGHT_MODES.map((mode, index) => {
                  const Icon = MODE_ICONS[mode.id as keyof typeof MODE_ICONS] ?? BoltIcon
                  const selected = show.lightMode === mode.id
                  return (
                    <button
                      key={mode.id}
                      type="button"
                      onClick={() => session.setLightMode(mode.id)}
                      className={`mode-btn ${selected ? 'mode-btn-active' : ''}`}
                      data-testid={`light-${mode.id}`}
                    >
                      <div className="flex items-center justify-between">
                        <Icon
                          className="h-4 w-4"
                          style={{ color: mode.accent }}
                        />
                        <span className="numeric text-[8px] tracking-[0.14em] text-white/20">
                          0{index + 1}
                        </span>
                      </div>
                      <div className="mt-2">
                        <ModeSwatch mode={mode.id} palette={show.palette} />
                      </div>
                      <div className="mt-2 text-[9px] font-semibold uppercase tracking-[0.1em] text-white/80">
                        {mode.label}
                      </div>
                      <div className="mt-0.5 text-[8px] uppercase tracking-[0.06em] text-white/28">
                        {mode.hint}
                      </div>
                      {selected && (
                        <span
                          className="absolute inset-x-0 bottom-0 h-[2px]"
                          style={{ backgroundColor: mode.accent }}
                        />
                      )}
                    </button>
                  )
                })}
              </div>

              <div className="mt-4 border-t border-white/[0.06] pt-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="telemetry">Palette · node color field</span>
                  <span className="text-[8px] uppercase tracking-[0.12em] text-white/20">
                    {activePalette ? activePalette.name : 'Custom mix'}
                  </span>
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {PALETTES.map((palette) => {
                    const selected = activePalette?.id === palette.id
                    return (
                      <button
                        key={palette.id}
                        type="button"
                        onClick={() => session.setPalette(palette.colors)}
                        className={`group flex items-center gap-2 rounded-lg border px-2 py-1.5 transition ${
                          selected
                            ? 'border-neon-cyan/50 bg-neon-cyan/[0.06]'
                            : 'border-white/[0.08] bg-white/[0.02] hover:border-white/20'
                        }`}
                        aria-label={`Palette ${palette.name}`}
                      >
                        <span className="flex overflow-hidden rounded-sm">
                          {palette.colors.map((color) => (
                            <span
                              key={color}
                              className="h-3.5 w-2"
                              style={{ backgroundColor: color }}
                            />
                          ))}
                        </span>
                        <span
                          className={`text-[8px] uppercase tracking-[0.08em] ${
                            selected ? 'text-neon-cyan' : 'text-white/40'
                          }`}
                        >
                          {palette.name}
                        </span>
                      </button>
                    )
                  })}
                </div>

                <div className="mt-3 flex flex-wrap items-center gap-3">
                  <span className="telemetry">Custom stops</span>
                  <div className="flex items-center gap-2">
                    {[0, 1, 2, 3].map((index) => {
                      const value = show.palette[index] ?? PALETTES[0].colors[index]
                      return (
                        <label
                          key={index}
                          className="relative h-8 w-8 cursor-pointer rounded-full border border-white/25 transition hover:scale-105"
                          style={{
                            backgroundColor: value,
                            boxShadow: `0 0 18px -6px ${value}`,
                          }}
                          title={`Custom color ${index + 1}: ${value}`}
                        >
                          <input
                            type="color"
                            value={value}
                            onChange={(event) => setPaletteColor(index, event.target.value)}
                            className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                            aria-label={`Palette color ${index + 1}`}
                          />
                        </label>
                      )
                    })}
                  </div>
                  <span className="hidden text-[8px] uppercase tracking-[0.1em] text-white/22 sm:inline">
                    Tap a stop to mix
                  </span>
                </div>
              </div>
            </Panel>

            <Panel
              kicker="Spatial routing · drag or click"
              title="Stage Field"
              actions={
                <span className="rounded-full border border-white/10 px-2.5 py-1 font-mono text-[8px] uppercase tracking-[0.1em] text-white/35">
                  {nodes.length} mapped
                </span>
              }
            >
              <SpatialField
                nodes={nodes}
                show={show}
                now={now}
                onAssign={(nodeId, zone) => session.assignZone(nodeId, zone)}
                onCycle={(nodeId) => session.cycleZone(nodeId)}
                onOpenQr={() => setQrOpen(true)}
              />
            </Panel>
          </div>

          <div className="grid min-w-0 gap-4">
            <Panel
              kicker="Room access · capability token"
              title="Join the Swarm"
              actions={
                <span className="inline-flex items-center gap-1.5 text-[8px] uppercase tracking-[0.12em] text-white/35">
                  <StatusDot tone="lime" pulse />
                  Open
                </span>
              }
            >
              <div className="flex items-center gap-4">
                <div className="relative shrink-0">
                  <div className="pointer-events-none absolute -inset-3 rounded-[20px] bg-neon-cyan/10 blur-xl" />
                  <div className="pointer-events-none absolute -inset-2 animate-breathe rounded-[18px] border border-neon-cyan/15" />
                  <span className="pointer-events-none absolute -left-1 -top-1 z-10 h-3.5 w-3.5 rounded-tl border-l-2 border-t-2 border-neon-cyan/80" />
                  <span className="pointer-events-none absolute -right-1 -top-1 z-10 h-3.5 w-3.5 rounded-tr border-r-2 border-t-2 border-neon-cyan/80" />
                  <span className="pointer-events-none absolute -bottom-1 -left-1 z-10 h-3.5 w-3.5 rounded-bl border-b-2 border-l-2 border-neon-cyan/80" />
                  <span className="pointer-events-none absolute -bottom-1 -right-1 z-10 h-3.5 w-3.5 rounded-br border-b-2 border-r-2 border-neon-cyan/80" />
                  <button
                    type="button"
                    onClick={() => setQrOpen(true)}
                    className="relative block rounded-xl bg-white p-2 shadow-[0_0_36px_-14px_rgba(0,240,255,.8)] transition hover:scale-[1.02]"
                    aria-label="Open large room QR code"
                  >
                    <QRCodeSVG
                      value={snapshot.qrUrl}
                      size={92}
                      level="M"
                      marginSize={2}
                      bgColor="#FFFFFF"
                      fgColor="#07080D"
                      title={`Join room ${roomId}`}
                    />
                  </button>
                </div>
                <div className="min-w-0 flex-1">
                  <div className="telemetry">Scan or type</div>
                  <div className="mt-0.5 font-display text-3xl font-bold tracking-[0.3em] text-neon-cyan text-glow-cyan">
                    {roomId}
                  </div>
                  <p className="mt-1 text-[9px] leading-4 text-white/30">
                    Phones join instantly. No app, no account.
                  </p>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => setQrOpen(true)}
                      className="btn-cyan !px-2.5 !py-1.5 !text-[8px]"
                    >
                      <QrIcon className="h-3 w-3" /> QR
                    </button>
                    <button
                      type="button"
                      onClick={() => void copyLink()}
                      className="btn-ghost !px-2.5 !py-1.5 !text-[8px]"
                    >
                      {copied ? <CheckIcon className="h-3 w-3" /> : <CopyIcon className="h-3 w-3" />}
                      {copied ? 'Copied' : 'Copy link'}
                    </button>
                  </div>
                </div>
              </div>

              <div className="mt-4 grid grid-cols-3 gap-3 border-t border-white/[0.06] pt-3">
                <Metric
                  label="Nodes"
                  value={nodes.length}
                  unit="linked"
                  tone="cyan"
                />
                <Metric
                  label="Avg RTT"
                  value={snapshot.avgRttMs !== null ? snapshot.avgRttMs.toFixed(1) : '—'}
                  unit="ms"
                />
                <Metric
                  label="Swarm"
                  value={snapshot.avgAccuracyMs !== null ? `±${formatAccuracy(snapshot.avgAccuracyMs)}` : '—'}
                  unit="ms"
                  tone={snapshot.avgAccuracyMs === null ? 'neutral' : 'lime'}
                />
              </div>
              <div className="mt-3 flex items-center gap-1.5">
                {transportBadge('Local bus', snapshot.transportDetail.local)}
                {transportBadge('P2P', snapshot.transportDetail.p2p)}
                <span className="ml-auto text-[8px] uppercase tracking-[0.1em] text-white/20">
                  {snapshot.transportMode}
                </span>
              </div>
            </Panel>

            <Panel
              kicker="Spatial roster · live screen preview"
              title="Live Node Grid"
              padded={false}
              actions={
                <span className="rounded-full border border-white/10 px-2.5 py-1 text-[9px] numeric text-white/50">
                  {String(nodes.length).padStart(2, '0')} / 24
                </span>
              }
            >
              {nodes.length === 0 ? (
                <div className="flex flex-col items-center px-5 py-10 text-center">
                  <div className="relative flex h-20 w-20 items-center justify-center rounded-2xl border border-dashed border-white/15 bg-white/[0.02]">
                    <div className="absolute inset-2 animate-ring rounded-xl border border-neon-cyan/15" />
                    <QrIcon className="h-7 w-7 text-neon-cyan/60" />
                  </div>
                  <h3 className="mt-4 font-display text-sm font-semibold tracking-[0.12em] text-white/75">
                    NO NODES IN THE ROOM
                  </h3>
                  <p className="mt-2 max-w-[260px] text-[10px] leading-5 text-white/30">
                    Scan the QR with a phone. Each node appears here with its seat, clock lock,
                    RTT and live screen color.
                  </p>
                  <button
                    type="button"
                    onClick={() => setQrOpen(true)}
                    className="btn-cyan mt-4 !px-3 !py-2 !text-[9px]"
                  >
                    <QrIcon className="h-3.5 w-3.5" /> Show join QR
                  </button>
                </div>
              ) : (
                <div className="console-scroll grid max-h-[520px] gap-2 overflow-y-auto p-3">
                  {nodes.map((node) => (
                    <NodeCard
                      key={node.nodeId}
                      node={node}
                      show={show}
                      now={now}
                      onZone={(zone) => session.assignZone(node.nodeId, zone)}
                    />
                  ))}
                </div>
              )}
            </Panel>

            <Panel
              kicker="Event bus · host log"
              title="Console Feed"
              padded={false}
              actions={
                <span className="inline-flex items-center gap-1.5 text-[8px] uppercase tracking-[0.12em] text-white/35">
                  <span className="h-1.5 w-1.5 animate-blink rounded-full bg-neon-cyan" />
                  Live
                </span>
              }
            >
              <div className="console-scroll max-h-[224px] overflow-y-auto px-4 py-3">
                {snapshot.log.length === 0 ? (
                  <div className="py-4 text-center text-[9px] uppercase tracking-[0.14em] text-white/25">
                    Waiting for telemetry…
                  </div>
                ) : (
                  <ol className="space-y-1.5">
                    {snapshot.log.slice(0, 14).map((entry) => (
                      <li key={entry.id} className="flex items-start gap-2 text-[9px] leading-4">
                        <span className="numeric shrink-0 text-white/20">
                          {new Date(entry.at).toLocaleTimeString([], {
                            hour12: false,
                            hour: '2-digit',
                            minute: '2-digit',
                            second: '2-digit',
                          })}
                        </span>
                        <span
                          className={`mt-[5px] h-1 w-1 shrink-0 rounded-full ${
                            entry.level === 'error'
                              ? 'bg-neon-magenta'
                              : entry.level === 'warn'
                                ? 'bg-neon-amber'
                                : entry.level === 'cue'
                                  ? 'bg-neon-cyan'
                                  : 'bg-white/25'
                          }`}
                        />
                        <span className={`min-w-0 break-words ${LOG_TONES[entry.level] ?? 'text-white/45'}`}>
                          {entry.text}
                        </span>
                      </li>
                    ))}
                  </ol>
                )}
              </div>
            </Panel>

            <Panel
              kicker="Pre-flight · go / no-go"
              title="Show Readiness"
              actions={
                <span
                  className={`rounded-full border px-2.5 py-1 font-mono text-[8px] uppercase tracking-[0.12em] ${
                    showReady
                      ? 'border-neon-lime/30 bg-neon-lime/[0.06] text-neon-lime'
                      : 'border-neon-amber/25 bg-neon-amber/[0.05] text-neon-amber/75'
                  }`}
                >
                  {showReady ? 'Ready' : 'Hold'}
                </span>
              }
            >
              <div className="flex items-center gap-4">
                <div
                  className={`relative flex h-14 w-14 shrink-0 items-center justify-center rounded-full border ${
                    showReady
                      ? 'border-neon-lime/35 bg-neon-lime/[0.08] text-neon-lime'
                      : 'border-neon-amber/30 bg-neon-amber/[0.06] text-neon-amber'
                  }`}
                >
                  <span
                    className={`absolute inset-0 rounded-full border ${
                      showReady ? 'animate-breathe border-neon-lime/20' : 'border-neon-amber/10'
                    }`}
                  />
                  {showReady ? <CheckIcon className="h-5 w-5" /> : <WarningIcon className="h-5 w-5" />}
                </div>
                <div>
                  <div className="font-display text-xl font-semibold tracking-[-0.02em] text-white/88">
                    {showReady ? 'Ready to cue.' : 'Hold the room.'}
                  </div>
                  <div className="mt-1 font-mono text-[8px] uppercase leading-4 tracking-[0.1em] text-white/30">
                    {showReady
                      ? `${nodes.length} nodes locked · source armed`
                      : 'Complete the checks below to go live'}
                  </div>
                </div>
              </div>

              <div className="mt-4 divide-y divide-white/[0.045] overflow-hidden rounded-xl border border-white/[0.06] bg-black/20">
                {preflight.map((check) => (
                  <div key={check.key} className="flex items-center gap-2.5 px-3 py-2">
                    <span
                      className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
                        check.ok
                          ? 'border-neon-lime/30 bg-neon-lime/[0.08] text-neon-lime'
                          : 'border-white/10 text-white/20'
                      }`}
                    >
                      {check.ok ? (
                        <CheckIcon className="h-2.5 w-2.5" />
                      ) : (
                        <span className="h-1 w-1 rounded-full bg-current" />
                      )}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="text-[9px] font-medium uppercase tracking-[0.08em] text-white/50">
                        {check.label}
                      </div>
                      <div className="truncate font-mono text-[7px] uppercase tracking-[0.06em] text-white/22">
                        {check.detail}
                      </div>
                    </div>
                    <span
                      className={`font-mono text-[7px] uppercase tracking-[0.12em] ${
                        check.ok ? 'text-neon-lime/60' : 'text-white/18'
                      }`}
                    >
                      {check.ok ? 'OK' : 'WAIT'}
                    </span>
                  </div>
                ))}
              </div>

              <div className="mt-3 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setQrOpen(true)}
                  className="btn-ghost !px-2 !py-2 !text-[8px]"
                >
                  <QrIcon className="h-3 w-3" /> Add nodes
                </button>
                <button
                  type="button"
                  onClick={() => void copyLink()}
                  className="btn-ghost !px-2 !py-2 !text-[8px]"
                >
                  {copied ? <CheckIcon className="h-3 w-3" /> : <CopyIcon className="h-3 w-3" />}
                  {copied ? 'Copied' : 'Copy link'}
                </button>
              </div>
            </Panel>
          </div>
        </div>

        {!embed && (
        <footer className="mt-5 flex flex-col gap-2 border-t border-white/[0.05] pt-3 text-[8px] uppercase tracking-[0.14em] text-white/20 sm:flex-row sm:items-center sm:justify-between">
          <span>
            CrowdSync host · node {snapshot.nodeId.slice(-6).toUpperCase()} · clock master
          </span>
          <span className="flex items-center gap-3">
            <span>{show.track.kind === 'synth' ? 'Local synth' : 'Uploaded track'}</span>
            <span className="text-neon-cyan/40">rev {show.revision}</span>
            <span>{snapshot.transportMode} transport</span>
            <a
              href={SOURCE_URL}
              target="_blank"
              rel="noreferrer"
              className="text-white/35 transition hover:text-neon-cyan"
            >
              GitHub ↗
            </a>
          </span>
        </footer>
        )}
      </main>

      <QRCodeModal
        open={qrOpen}
        onClose={() => setQrOpen(false)}
        url={snapshot.qrUrl}
        roomId={roomId}
      />
    </div>
  )
}

export default function HostConsolePage() {
  const { roomId } = useParams()
  const room = readRoomId(roomId)
  const transport = useMemo(
    () => parseTransportMode(new URLSearchParams(window.location.search).get('transport')),
    [],
  )
  const embed = useMemo(
    () => new URLSearchParams(window.location.search).get('embed') === '1',
    [],
  )

  if (!room) return <Navigate to="/" replace />
  return <HostConsole key={room} roomId={room} transport={transport} embed={embed} />
}
