import { useEffect, useState, useSyncExternalStore } from 'react'
import { GuestSession, type GuestSessionOptions } from '../core/guestSession'
import { HostSession } from '../core/hostSession'
import type { TransportMode } from '../core/types'

export function useHostSession(roomId: string, transport: TransportMode) {
  const [session] = useState(() => new HostSession(roomId, transport))
  const snapshot = useSyncExternalStore(
    session.subscribe,
    session.getSnapshot,
    session.getSnapshot,
  )

  useEffect(() => {
    void session.start()
    return () => session.stop()
  }, [session])

  return { session, snapshot }
}

export function useGuestSession(roomId: string, options: GuestSessionOptions) {
  const [session] = useState(() => new GuestSession(roomId, options))
  const snapshot = useSyncExternalStore(
    session.subscribe,
    session.getSnapshot,
    session.getSnapshot,
  )

  useEffect(() => {
    void session.start()
    return () => session.stop()
  }, [session])

  return { session, snapshot }
}

/** Local monotonic clock for countdowns and host-side previews. */
export function useNow(intervalMs = 200): number {
  const [now, setNow] = useState(() => performance.now())
  useEffect(() => {
    const id = window.setInterval(() => setNow(performance.now()), intervalMs)
    return () => window.clearInterval(id)
  }, [intervalMs])
  return now
}
