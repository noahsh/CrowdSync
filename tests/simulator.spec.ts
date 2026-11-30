import { test, expect, type Frame } from '@playwright/test'

test('4-node simulator auto-arms, locks all guests and runs the color wave', async ({ page }) => {
  const errors: string[] = []
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`console: ${message.text()}`)
  })
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`))

  await page.goto('/demo')
  await expect(page.getByText(/3\/3 nodes/i)).toBeVisible({ timeout: 30_000 })

  const guestFrames = () =>
    page.frames().filter((frame) => frame.url().includes('/join/DEMO') && frame.url().includes('sim=1'))

  const guestState = async (frame: Frame) => {
    try {
      return await frame.evaluate(() => {
        const debug = window.__CROWDSYNC__
        const snapshot = debug?.getSnapshot()
        if (!snapshot || snapshot.role !== 'guest') return null
        return {
          status: snapshot.status,
          seat: snapshot.seatIndex,
          accuracy: snapshot.sync.accuracyMs,
          samples: snapshot.sync.samples,
          playing: snapshot.show.playing,
          lightMode: snapshot.show.lightMode,
          total: snapshot.totalNodes,
          color: snapshot.light.color,
          phase: snapshot.light.phase,
          seatCount: snapshot.light.seatCount,
        }
      })
    } catch {
      return null
    }
  }

  const deadline = Date.now() + 40_000
  let lockedStates: Array<Awaited<ReturnType<typeof guestState>>> = []
  while (Date.now() < deadline) {
    const frames = guestFrames()
    if (frames.length === 3) {
      const candidate = await Promise.all(frames.map((frame) => guestState(frame)))
      if (
        candidate.every(
          (state) =>
            state?.status === 'locked' &&
            state.playing &&
            state.lightMode === 'color-wave' &&
            state.accuracy < 15,
        )
      ) {
        lockedStates = candidate
        break
      }
    }
    await page.waitForTimeout(400)
  }

  const states = lockedStates.filter(
    (state): state is NonNullable<typeof state> => state !== null,
  )
  expect(states).toHaveLength(3)
  expect(new Set(states.map((state) => state.seat))).toEqual(new Set([1, 2, 3]))
  expect(new Set(states.map((state) => state.color)).size).toBeGreaterThanOrEqual(2)
  for (const state of states) {
    expect(state.total).toBe(3)
    expect(state.seatCount).toBe(3)
    expect(state.samples).toBeGreaterThan(0)
    expect(state.accuracy).toBeLessThan(15)
  }

  let hostData: {
    nodes: number
    playing: boolean
    lightMode: string
    accuracy: number | null
    local: boolean
  } | null = null
  const hostDeadline = Date.now() + 20_000
  while (Date.now() < hostDeadline) {
    const hostFrame = page.frames().find((frame) => frame.url().includes('/host/DEMO'))
    if (hostFrame) {
      const candidate = await hostFrame
        .evaluate(() => {
          const snapshot = window.__CROWDSYNC__?.getSnapshot()
          if (!snapshot || snapshot.role !== 'host') return null
          return {
            nodes: snapshot.nodes.length,
            playing: snapshot.show.playing,
            lightMode: snapshot.show.lightMode,
            accuracy: snapshot.avgAccuracyMs,
            local: snapshot.transportDetail.local,
          }
        })
        .catch(() => null)
      if (
        candidate &&
        candidate.nodes === 3 &&
        candidate.playing &&
        candidate.lightMode === 'color-wave' &&
        candidate.local &&
        (candidate.accuracy ?? 999) < 15
      ) {
        hostData = candidate
        break
      }
    }
    await page.waitForTimeout(400)
  }

  expect(hostData).toBeTruthy()
  expect(hostData?.nodes).toBe(3)
  expect(hostData?.playing).toBe(true)
  expect(hostData?.lightMode).toBe('color-wave')
  expect(hostData?.local).toBe(true)
  expect(hostData?.accuracy ?? 999).toBeLessThan(15)

  await page.screenshot({ path: 'test-results/simulator.png' })

  if (errors.length > 0) console.error('Simulator console/page errors:\n' + errors.join('\n'))
  expect(errors).toEqual([])
})
