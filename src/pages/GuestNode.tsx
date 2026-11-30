import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, Navigate, useParams } from 'react-router-dom'
import { BrandMark } from '../components/Brand'
import { CueCountdown } from '../components/CueCountdown'
import { StatusDot } from '../components/ui'
import { formatAccuracy } from '../core/showMath'
import { LIGHT_MODES, SYNC_TARGET_MS, type TransportMode, type Zone } from '../core/types'
import { useGuestSession } from '../state/sessions'
import { parseSeat, parseTransportMode, parseZone, readRoomId } from '../lib/params'
import { LockIcon, SignalIcon, VolumeIcon, WarningIcon } from '../components/icons'
function MiniStat({ label, value, tone = 'text-white/70' }: { label: string; value: string; tone?: string }) {
  return (
    <div className="rounded-lg border border-white/[0.08] bg-black/25 px-2 py-2 text-center backdrop-blur">
      <div className="text-[8px] uppercase tracking-[0.16em] text-white/25">{label}</div>
      <div className={`numeric mt-1 text-[11px] font-semibold tracking-[0.04em] ${tone}`}>{value}</div>
    </div>
  )
}

function GuestNodeInner({
  roomId,
  transport,
  requestedSeat,
  requestedZone,
  sim,
}: {
  roomId: string
  transport: TransportMode
  requestedSeat?: number
  requestedZone?: Zone
  sim: boolean
}) {
  const options = useMemo(
    () => ({
      transport,
      requestedSeat,
      requestedZone,
      allowVisualOnlyUnlock: sim,
    }),
    [transport, requestedSeat, requestedZone, sim],
  )
  const { session, snapshot } = useGuestSession(roomId, options)
  const stageRef = useRef<HTMLDivElement>(null)
  const autoTried = useRef(false)
  const hideTimer = useRef<number | null>(null)
  const [unlocking, setUnlocking] = useState(false)
  const [unlockError, setUnlockError] = useState<string | null>(null)
  const [hudVisible, setHudVisible] = useState(true)

  const seated = snapshot.seatIndex > 0
  const seatText = `SEAT #${String(Math.max(1, snapshot.seatIndex)).padStart(2, '0')}`
  const clockLocked = snapshot.sync.samples > 0
  const locked = clockLocked && snapshot.unlocked && snapshot.sync.accuracyMs <= SYNC_TARGET_MS
  const audioLive = snapshot.audio.unlocked
  const nodeSuffix = snapshot.nodeId.slice(-4).toUpperCase()
  const hostPresent = snapshot.hostPresent
  const modeLabel =
    !snapshot.playing || snapshot.show.lightMode === 'idle'
      ? 'STANDBY'
      : (LIGHT_MODES.find((mode) => mode.id === snapshot.show.lightMode)?.label.toUpperCase() ??
        snapshot.show.lightMode.toUpperCase())

  const clearHideTimer = useCallback(() => {
    if (hideTimer.current !== null) {
      window.clearTimeout(hideTimer.current)
      hideTimer.current = null
    }
  }, [])

  const revealHud = useCallback(() => {
    setHudVisible(true)
    clearHideTimer()
    hideTimer.current = window.setTimeout(() => {
      setHudVisible(false)
      hideTimer.current = null
    }, 5_000)
  }, [clearHideTimer])

  useEffect(() => {
    const target = stageRef.current
    if (!target) return
    session.mountLight(target)
    return () => session.unmountLight()
  }, [session, snapshot.unlocked])

  useEffect(() => {
    if (!sim || autoTried.current) return
    autoTried.current = true
    const timer = window.setTimeout(() => {
      void session.unlock()
    }, 900)
    return () => window.clearTimeout(timer)
  }, [sim, session])

  useEffect(() => {
    if (!sim) return
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return
      const data = event.data as { type?: string; command?: string } | null
      if (data?.type === 'crowdsync:guest' && data.command === 'unlock') {
        void session.unlock()
      }
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [sim, session])

  // HUD lifecycle: always visible on the unlock screen, then 5s auto-fade.
  useEffect(() => {
    if (!snapshot.unlocked) {
      clearHideTimer()
      setHudVisible(true)
      return
    }
    revealHud()
    return clearHideTimer
  }, [snapshot.unlocked, revealHud, clearHideTimer])

  useEffect(() => {
    if (snapshot.unlocked && snapshot.playing) revealHud()
  }, [snapshot.playing, snapshot.unlocked, revealHud])

  useEffect(() => () => clearHideTimer(), [clearHideTimer])

  const handleUnlock = async () => {
    if (unlocking) return
    setUnlocking(true)
    setUnlockError(null)
    const ok = await session.unlock()
    setUnlocking(false)
    if (!ok && !sim) {
      setUnlockError(
        snapshot.audio.contextState === 'suspended'
          ? 'The browser blocked audio. Tap again directly on the button.'
          : 'Audio unlock failed. Try again — keep the phone unmuted.',
      )
    }
  }

  if (!snapshot.unlocked) {
    return (
      <div
        className="guest-stage bg-[#04050A]"
        data-testid="guest-root"
        data-status={snapshot.status}
        data-seat={snapshot.seatIndex}
        data-zone={snapshot.zone}
        data-accuracy={snapshot.sync.accuracyMs}
        data-unlocked="false"
      >
        <div ref={stageRef} className="absolute inset-0 z-0" data-testid="light-canvas">
          <div className="pointer-events-none absolute left-[-20%] top-[-20%] h-[60%] w-[60%] rounded-full bg-neon-cyan/[0.08] blur-3xl" />
          <div className="pointer-events-none absolute bottom-[-20%] right-[-10%] h-[55%] w-[55%] rounded-full bg-neon-magenta/[0.07] blur-3xl" />
        </div>
        <div className="pointer-events-none absolute inset-0 z-10 bg-[radial-gradient(circle_at_50%_35%,rgba(0,240,255,.1),transparent_55%),radial-gradient(circle_at_80%_90%,rgba(255,0,85,.08),transparent_45%)]" />
        <div className="pointer-events-none absolute inset-0 z-10 bg-[linear-gradient(180deg,rgba(4,5,10,.72)_0%,rgba(4,5,10,.86)_42%,rgba(4,5,10,.97)_100%)] backdrop-blur-md" />
        <div className="stage-grid pointer-events-none absolute inset-0 z-10 opacity-35" />
        <div className="pointer-events-none absolute inset-0 z-10 grain-overlay opacity-[0.07]" />

        <div className="safe-top relative z-20 flex items-center justify-between px-5 pt-4">
          <div className="flex items-center gap-2">
            <BrandMark className="h-7 w-7" />
            <span className="font-display text-[11px] font-semibold tracking-[0.24em] text-white/75">
              CROWD<span className="text-neon-cyan">SYNC</span>
            </span>
          </div>
          <div className="hud-shell flex items-center gap-2 px-2.5 py-1.5">
            <StatusDot tone={hostPresent ? 'lime' : 'amber'} pulse />
            <span className="text-[8px] uppercase tracking-[0.14em] text-white/55">
              {sim ? 'Sim node' : 'Guest node'}
            </span>
          </div>
        </div>

        <div className="console-scroll relative z-20 h-[calc(100dvh-56px)] overflow-y-auto px-5">
          <div className="mx-auto flex min-h-full w-full max-w-md flex-col items-center justify-center py-6">
          <div className="text-[9px] uppercase tracking-[0.24em] text-neon-cyan/65">
            Room {roomId} · Node {nodeSuffix}
          </div>
          <h1 className="mt-3 text-center font-display text-[1.7rem] font-bold leading-tight tracking-[-0.02em] text-white">
            Join the stage.
          </h1>
          <p className="mt-2 max-w-[290px] text-center text-[10px] leading-5 tracking-[0.02em] text-white/40">
            {hostPresent
              ? 'Host linked. One tap arms your speaker and this phone’s pixel in the light field.'
              : `Searching for the host beacon in room ${roomId}. Tap anyway — we will lock the clock the moment it appears.`}
          </p>

          <div className="relative mt-8 flex items-center justify-center">
            <div className="pointer-events-none absolute inset-[-72px] animate-spin-slow rounded-full bg-[conic-gradient(from_0deg,transparent_0deg,rgba(0,240,255,.42)_28deg,rgba(139,92,255,.18)_72deg,transparent_150deg,transparent_360deg)] opacity-70 [mask-image:radial-gradient(circle,transparent_61%,black_62%,black_65%,transparent_66%)]" />
            <div className="pointer-events-none absolute inset-[-46px] rounded-full border border-dashed border-white/[0.07]" />
            <div className="pointer-events-none absolute inset-[-30px] animate-spin-slower rounded-full border border-dashed border-neon-cyan/10" />
            <div className="pointer-events-none absolute inset-[-24px] animate-ring rounded-full border border-neon-cyan/25" />
            <div className="pointer-events-none absolute inset-[-10px] rounded-full border border-neon-cyan/15" />
            {[0, 1, 2, 3, 4].map((index) => {
              const positions = [
                'left-[-34%] top-[18%]',
                'right-[-30%] top-[8%]',
                'left-[-24%] bottom-[12%]',
                'right-[-35%] bottom-[20%]',
                'left-[50%] top-[-44%]',
              ]
              const colors = ['#00F0FF', '#FF0055', '#B6FF3C', '#8B5CFF', '#FFB800']
              return (
                <span
                  key={index}
                  className={`pointer-events-none absolute h-1 w-1 animate-drift rounded-full ${positions[index]}`}
                  style={{
                    backgroundColor: colors[index],
                    boxShadow: `0 0 9px ${colors[index]}`,
                    animationDelay: `${-index * 1.7}s`,
                    opacity: 0.55,
                  }}
                />
              )
            })}
            <button
              type="button"
              onClick={() => void handleUnlock()}
              disabled={unlocking}
              className="group relative flex aspect-square w-[min(76vw,310px)] flex-col items-center justify-center overflow-hidden rounded-full border border-neon-cyan/50 bg-[radial-gradient(circle_at_45%_32%,rgba(0,240,255,.18),rgba(5,10,16,.96)_62%)] text-center shadow-[0_0_110px_-26px_rgba(0,240,255,.95),inset_0_0_70px_rgba(0,240,255,.06)] transition duration-200 active:scale-[0.98] disabled:opacity-70"
              data-testid="unlock-button"
              aria-label="Tap to sync and unlock audio"
            >
              <span className="pointer-events-none absolute inset-0 bg-[conic-gradient(from_180deg_at_50%_50%,transparent_0deg,rgba(0,240,255,.12)_60deg,transparent_140deg)] opacity-80" />
              <span className="pointer-events-none absolute inset-3 rounded-full border border-white/[0.07]" />
              <span className="pointer-events-none absolute inset-x-10 top-0 h-px bg-gradient-to-r from-transparent via-white/40 to-transparent" />
              <span className="relative flex h-12 w-12 items-center justify-center rounded-full border border-neon-cyan/40 bg-neon-cyan/10 text-neon-cyan shadow-[0_0_30px_-10px_rgba(0,240,255,.9)]">
                {unlocking ? <SignalIcon className="h-5 w-5 animate-pulse" /> : <LockIcon className="h-5 w-5" />}
              </span>
              <span className="relative mt-4 block font-display text-[1.5rem] font-bold leading-tight tracking-[0.01em] text-white">
                {unlocking ? 'SYNCING…' : 'TAP TO SYNC'}
              </span>
              <span className="relative mt-1 block font-mono text-[9px] uppercase tracking-[0.2em] text-neon-cyan/80">
                &amp; unlock audio
              </span>
              <span className="relative mt-4 flex items-center gap-1.5 font-mono text-[7px] uppercase tracking-[0.12em] text-white/25">
                <VolumeIcon className="h-3 w-3" />
                audiocontext · wakelock
              </span>
            </button>
          </div>

          <div className="mt-8 grid w-full max-w-[300px] grid-cols-3 gap-2">
            <MiniStat
              label="Host"
              value={hostPresent ? 'FOUND' : 'SEEKING'}
              tone={hostPresent ? 'text-neon-lime' : 'text-neon-amber'}
            />
            <MiniStat
              label="Clock"
              value={clockLocked ? `±${formatAccuracy(snapshot.sync.accuracyMs)}ms` : 'SYNCING'}
              tone={clockLocked ? 'text-neon-cyan' : 'text-white/40'}
            />
            <MiniStat
              label="Seat"
              value={seated ? `#${String(snapshot.seatIndex).padStart(2, '0')}` : '—'}
            />
          </div>

          <div className="mt-2.5 flex flex-wrap items-center justify-center gap-1.5">
            {[
              { label: 'Clock sync', active: clockLocked, tone: 'border-neon-cyan/25 text-neon-cyan/70' },
              { label: 'Host link', active: hostPresent, tone: 'border-neon-lime/25 text-neon-lime/70' },
              { label: 'Wake lock', active: snapshot.wakeLock, tone: 'border-white/15 text-white/45' },
            ].map((item) => (
              <span
                key={item.label}
                className={`inline-flex items-center gap-1.5 rounded-full border bg-black/30 px-2 py-1 font-mono text-[7px] uppercase tracking-[0.12em] ${
                  item.active ? item.tone : 'border-white/[0.06] text-white/20'
                }`}
              >
                <span
                  className={`h-1 w-1 rounded-full ${
                    item.active ? 'bg-current shadow-[0_0_6px_currentColor]' : 'bg-white/15'
                  }`}
                />
                {item.label}
              </span>
            ))}
          </div>

          {(unlockError || snapshot.error) && (
            <div className="mt-4 flex max-w-[300px] items-start gap-2 rounded-lg border border-neon-magenta/25 bg-neon-magenta/[0.06] px-3 py-2 text-[9px] leading-4 text-[#ff7a9f]">
              <WarningIcon className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{unlockError ?? snapshot.error}</span>
            </div>
          )}

          <p className="mt-6 max-w-[280px] text-center text-[8px] uppercase leading-4 tracking-[0.12em] text-white/22">
            Turn media volume up · place phone face up · keep this tab in front
          </p>

          <div className="mt-5 flex items-center gap-3">
            <Link
              to="/"
              className="text-[8px] uppercase tracking-[0.14em] text-white/25 underline-offset-4 transition hover:text-white/50 hover:underline"
            >
              Leave room
            </Link>
            {sim && (
              <span className="rounded border border-neon-amber/20 px-1.5 py-0.5 text-[7px] uppercase tracking-[0.12em] text-neon-amber/70">
                Simulator
              </span>
            )}
          </div>
        </div>
        </div>
      </div>
    )
  }

  return (
    <div
      className="guest-stage no-touch bg-black"
      data-testid="guest-root"
      data-status={snapshot.status}
      data-seat={snapshot.seatIndex}
      data-zone={snapshot.zone}
      data-accuracy={snapshot.sync.accuracyMs}
      data-unlocked="true"
      data-playing={snapshot.playing ? 'true' : 'false'}
      onPointerDown={() => revealHud()}
    >
      <div ref={stageRef} className="light-stage absolute inset-0 z-0" data-testid="light-canvas">
        <div className="pointer-events-none absolute inset-0 z-[3]">
          <div
            className="light-orbit animate-spin-slow"
            style={{ width: '58vmin', height: '58vmin', borderStyle: 'dashed', borderRightColor: 'transparent', borderBottomColor: 'transparent' }}
          />
          <div
            className="light-orbit animate-spin-slower"
            style={{ width: '84vmin', height: '84vmin', borderTopColor: 'transparent' }}
          />
          <div className="light-orbit" style={{ width: '42vmin', height: '42vmin', opacity: 0.08 }} />
          <span className="light-bracket left-4 top-4 border-l-2 border-t-2" />
          <span className="light-bracket right-4 top-4 border-r-2 border-t-2" />
          <span className="light-bracket bottom-4 left-4 border-b-2 border-l-2" />
          <span className="light-bracket bottom-4 right-4 border-b-2 border-r-2" />
        </div>
      </div>
      <div className="pointer-events-none absolute inset-0 z-[1] bg-[radial-gradient(circle_at_50%_50%,transparent_38%,rgba(0,0,0,.38)_100%)]" />

      <CueCountdown session={session} show={snapshot.show} seatIndex={snapshot.seatIndex} />

      <div
        className={`hud-transition pointer-events-none absolute left-3 z-20 max-w-[calc(100vw-24px)] sm:left-4 ${
          hudVisible ? 'hud-visible' : 'hud-hidden'
        }`}
        style={{ top: 'max(12px, env(safe-area-inset-top))' }}
        data-testid="guest-hud"
      >
        <div className="hud-shell relative overflow-hidden px-3.5 py-2.5">
          <span className="pointer-events-none absolute inset-x-4 top-0 h-px animated-hairline opacity-40" />
          <span
            className="pointer-events-none absolute inset-x-4 bottom-0 h-px opacity-50"
            style={{
              background: `linear-gradient(90deg, ${snapshot.show.palette.join(', ')})`,
            }}
          />
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <StatusDot tone={locked ? 'cyan' : 'amber'} pulse={locked} />
            <span
              className={`text-[10px] font-semibold tracking-[0.04em] ${
                locked ? 'text-white' : 'text-neon-amber'
              }`}
              data-testid="lock-badge"
            >
              {locked ? `LOCKED ±${formatAccuracy(snapshot.sync.accuracyMs)}ms` : 'SYNCING CLOCK'}
            </span>
            <span className="text-[9px] text-white/25">|</span>
            <span className="text-[9px] tracking-[0.04em] text-white/70" data-testid="guest-seat">
              {seatText}
            </span>
            <span className="text-[9px] text-white/25">|</span>
            <span className="text-[9px] tracking-[0.04em] text-white/70" data-testid="guest-zone">
              ZONE: {snapshot.zone}
            </span>
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[8px] uppercase tracking-[0.1em] text-white/35">
            <span className="numeric">{roomId}</span>
            <span className="text-white/15">·</span>
            <span className={snapshot.playing ? 'text-neon-cyan/70' : ''}>{modeLabel}</span>
            <span className="text-white/15">·</span>
            <span className={hostPresent ? 'text-neon-lime/60' : 'text-neon-amber/80'}>
              {hostPresent ? 'Host linked' : 'Host lost'}
            </span>
            <span className="text-white/15">·</span>
            <span className={audioLive ? 'text-neon-lime/60' : 'text-neon-amber/80'}>
              {audioLive ? 'Audio live' : 'Visual only'}
            </span>
            {snapshot.wakeLock && (
              <>
                <span className="text-white/15">·</span>
                <span>Wake</span>
              </>
            )}
          </div>
          <div className="mt-1.5 flex items-center gap-1">
            {snapshot.show.palette.slice(0, 5).map((color, index) => (
              <span
                key={`${color}-${index}`}
                className="h-1 w-4 rounded-full"
                style={{ backgroundColor: color, opacity: 0.75 }}
              />
            ))}
            <span className="ml-1 text-[7px] uppercase tracking-[0.1em] text-white/20">
              {nodeSuffix} · {snapshot.totalNodes} nodes
            </span>
          </div>
        </div>
      </div>

      {!snapshot.playing && (
        <div className="pointer-events-none absolute inset-0 z-10 flex flex-col items-center justify-center px-5 text-center">
          <div className="relative flex h-24 w-24 items-center justify-center">
            <span className="absolute inset-0 animate-ring rounded-full border border-neon-cyan/15" />
            <span className="absolute inset-[-14px] rounded-full border border-dashed border-white/[0.06]" />
            <span className="absolute inset-[-30px] rounded-full border border-white/[0.03]" />
            <span className="flex h-16 w-16 items-center justify-center rounded-full border border-white/10 bg-black/25 backdrop-blur">
              <BrandMark className="h-9 w-9 opacity-45" />
            </span>
          </div>
          <div className="mt-7 flex items-center gap-2">
            <StatusDot tone={hostPresent ? 'cyan' : 'amber'} pulse />
            <span className="font-mono text-[8px] uppercase tracking-[0.24em] text-white/30">
              {seatText} · node armed
            </span>
          </div>
          <div className="mt-2 font-display text-xl font-semibold tracking-[0.26em] text-white/55">
            STANDING BY
          </div>
          <div className="mt-2 font-mono text-[8px] uppercase tracking-[0.16em] text-white/22">
            {hostPresent ? `Room ${roomId} · waiting for the host cue` : 'Searching for host beacon'}
          </div>
          <div className="mt-5 flex items-center gap-1.5">
            {snapshot.show.palette.slice(0, 5).map((color, index) => (
              <span
                key={`${color}-${index}`}
                className="h-0.5 w-5 rounded-full opacity-40"
                style={{ backgroundColor: color }}
              />
            ))}
          </div>
        </div>
      )}

      {!hostPresent && (
        <div className="pointer-events-none absolute left-1/2 top-[84px] z-20 -translate-x-1/2 whitespace-nowrap rounded-full border border-neon-amber/25 bg-black/55 px-3 py-1 text-[8px] uppercase tracking-[0.14em] text-neon-amber/80 backdrop-blur">
          Host signal lost · holding clock
        </div>
      )}

      {snapshot.show.lightMode === 'torch' && snapshot.light.torch === 'fallback' && (
        <div className="pointer-events-none absolute bottom-14 left-1/2 z-20 -translate-x-1/2 whitespace-nowrap rounded-full border border-neon-amber/25 bg-black/55 px-3 py-1 text-[8px] uppercase tracking-[0.14em] text-neon-amber/75 backdrop-blur">
          Torch unavailable · screen strobe
        </div>
      )}

      {!audioLive && (
        <div className="pointer-events-none absolute bottom-9 left-1/2 z-20 -translate-x-1/2 whitespace-nowrap rounded-full border border-white/10 bg-black/45 px-3 py-1 text-[8px] uppercase tracking-[0.12em] text-white/40 backdrop-blur">
          Autoplay blocked · visual show only
        </div>
      )}

      <div
        className={`pointer-events-none absolute inset-x-0 z-20 flex justify-center transition-opacity duration-500 ${
          hudVisible ? 'opacity-0' : 'opacity-100'
        }`}
        style={{ bottom: 'max(12px, env(safe-area-inset-bottom))' }}
      >
        <span className="rounded-full border border-white/[0.08] bg-black/30 px-3 py-1 text-[7px] uppercase tracking-[0.18em] text-white/30 backdrop-blur">
          Tap anywhere for telemetry
        </span>
      </div>
    </div>
  )
}

export default function GuestNodePage() {
  const { roomId } = useParams()
  const room = readRoomId(roomId)
  const search = useMemo(() => new URLSearchParams(window.location.search), [])
  const transport = parseTransportMode(search.get('transport'))
  const requestedSeat = parseSeat(search.get('seat'))
  const requestedZone = parseZone(search.get('zone'))
  const sim = search.get('sim') === '1'

  if (!room) return <Navigate to="/" replace />
  return (
    <GuestNodeInner
      key={room}
      roomId={room}
      transport={transport}
      requestedSeat={requestedSeat}
      requestedZone={requestedZone}
      sim={sim}
    />
  )
}
