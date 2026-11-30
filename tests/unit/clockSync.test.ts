import { describe, expect, it } from 'vitest'
import {
  ClockFilter,
  ClockSyncClient,
  computeClockSample,
  type ClockSample,
} from '../../src/core/clockSync'

const TRUE_OFFSET = 1_200

/** Build a sample for a host whose clock is `offset` ms ahead of the guest. */
function sample(options: {
  guestSend: number
  offset?: number
  upDelay?: number
  downDelay?: number
  processing?: number
}): ClockSample {
  const offset = options.offset ?? TRUE_OFFSET
  const up = options.upDelay ?? 2
  const down = options.downDelay ?? 2
  const processing = options.processing ?? 1
  const t0 = options.guestSend
  const t1 = t0 + offset + up
  const t2 = t1 + processing
  const t3 = t2 - offset + down
  const computed = computeClockSample(t0, t1, t2, t3)
  if (!computed) throw new Error('invalid simulated sample')
  return computed
}

/** Deterministic pseudo-random jitter in [-3, +3] ms. */
function makeJitter(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state * 1_664_525 + 1_013_904_223) >>> 0
    return ((state % 60_001) / 10_000) - 3
  }
}

describe('computeClockSample', () => {
  it('computes RTT and offset with the Cristian/NTP formulas', () => {
    // t0 guest send, host receives 10ms later, 2ms processing, 4ms reply.
    const t0 = 1_000
    const t1 = 1_000 + 500 + 10
    const t2 = t1 + 2
    const t3 = t2 - 500 + 4
    const sampleResult = computeClockSample(t0, t1, t2, t3)

    expect(sampleResult).not.toBeNull()
    expect(sampleResult?.rtt).toBe(14) // (t3-t0) - processing
    // The +3ms upstream/downstream asymmetry is the measurable error.
    expect(sampleResult?.offset).toBeCloseTo(503, 6)
  })

  it('rejects impossible timestamps and negative corrected RTT', () => {
    expect(computeClockSample(10, 20, 15, 25)).toBeNull() // host replied before receiving
    expect(computeClockSample(100, 110, 112, 90)).toBeNull() // t3 before t0
    expect(computeClockSample(Number.NaN, 1, 2, 3)).toBeNull()
  })
})

describe('ClockFilter', () => {
  it('keeps a 12-sample sliding window and trims the top/bottom 25% RTT outliers', () => {
    const filter = new ClockFilter()
    const delays: Array<[number, number]> = []
    for (let index = 0; index < 12; index++) {
      if (index === 2 || index === 6 || index === 10) {
        // Three pathological samples: huge upstream queueing, tiny reply.
        delays.push([180 + index, 1])
      } else {
        delays.push([2 + (index % 2), 2 + (index % 2)])
      }
    }

    delays.forEach(([up, down], index) => {
      filter.add(sample({ guestSend: 1_000 + index * 500, upDelay: up, downDelay: down }))
    })

    const snapshot = filter.getSnapshot()
    expect(snapshot.samples).toBe(12)
    expect(snapshot.kept).toBe(6) // 12 - floor(12*0.25)*2
    expect(Math.abs(snapshot.offsetMs - TRUE_OFFSET)).toBeLessThan(5)
    expect(snapshot.accuracyMs).toBeLessThan(5)
  })

  it('converges within 10ms under ±3ms symmetric network jitter', () => {
    const filter = new ClockFilter()
    const jitter = makeJitter(0xc0ffee)
    let finalOffset = 0

    for (let index = 0; index < 12; index++) {
      const up = 2 + jitter()
      const down = 2 + jitter()
      const snapshot = filter.add(
        sample({ guestSend: 10_000 + index * 333, upDelay: up, downDelay: down }),
      )
      finalOffset = snapshot.offsetMs
    }

    expect(filter.sampleCount).toBe(12)
    expect(Math.abs(finalOffset - TRUE_OFFSET)).toBeLessThan(10)
    // With symmetric jitter the residual error is usually well under 1ms.
    expect(Math.abs(finalOffset - TRUE_OFFSET)).toBeLessThan(1)
  })

  it('keeps the newest samples when the window rolls over', () => {
    const filter = new ClockFilter()
    for (let index = 0; index < 20; index++) {
      filter.add(sample({ guestSend: 1_000 + index * 250, offset: 10_000 + index }))
    }
    expect(filter.sampleCount).toBe(12)
    // Only the final 12 (offset 10_008..10_019) survive.
    expect(filter.getOffsetMs()).toBeGreaterThan(10_008)
    expect(filter.getOffsetMs()).toBeLessThan(10_020)
  })
})

describe('ClockSyncClient end-to-end estimator', () => {
  it('converges through real pong handling with deterministic jitter', () => {
    let guestNow = 50_000
    let capturedPing: { nonce: string; t0: number } | null = null
    const client = new ClockSyncClient({
      sendPing: (payload) => {
        capturedPing = payload
      },
      now: () => guestNow,
      initialBurst: 0,
      resyncIntervalMs: 60_000,
      onUpdate: () => undefined,
    })
    client.start()

    const jitter = makeJitter(42)
    for (let index = 0; index < 16; index++) {
      guestNow = 50_000 + index * 700
      client.pingNow()
      const ping = capturedPing as { nonce: string; t0: number } | null
      if (!ping) throw new Error('client did not emit a ping')

      const up = 2 + jitter()
      const down = 2 + jitter()
      const processing = 1
      const t1 = ping.t0 + TRUE_OFFSET + up
      const t2 = t1 + processing
      guestNow = t2 - TRUE_OFFSET + down

      client.handlePong({ nonce: ping.nonce, t0: ping.t0, t1, t2 })
    }

    client.stop()

    expect(client.hasLock).toBe(true)
    expect(client.getSnapshot().samples).toBe(12) // sliding window cap
    expect(Math.abs(client.getOffsetMs() - TRUE_OFFSET)).toBeLessThan(10)
    expect(client.getSyncedTimeMs()).toBeGreaterThan(guestNow)
  })

  it('ignores unsolicited or replayed pongs', () => {
    let guestNow = 100
    let ping: { nonce: string; t0: number } | null = null
    const client = new ClockSyncClient({
      sendPing: (payload) => {
        ping = payload
      },
      now: () => guestNow,
      initialBurst: 0,
    })
    client.start()
    client.pingNow()
    const captured = ping as { nonce: string; t0: number } | null
    if (!captured) throw new Error('no ping')

    const pong = {
      nonce: captured.nonce,
      t0: captured.t0,
      t1: captured.t0 + 500 + 2,
      t2: captured.t0 + 500 + 3,
    }
    guestNow = 105
    expect(client.handlePong(pong)).not.toBeNull()
    // Replay is dropped: the nonce was consumed.
    expect(client.handlePong(pong)).toBeNull()
    // Unknown nonce is dropped.
    expect(client.handlePong({ ...pong, nonce: 'bogus' })).toBeNull()
    client.stop()
  })
})
