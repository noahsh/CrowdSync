import { test, expect, type Page } from '@playwright/test'

const ROOM = 'SWM1'

interface GuestInfo {
  status: string
  unlocked: boolean
  accuracy: number
  samples: number
  seat: number
  zone: string
  total: number
  hostPresent: boolean
  playing: boolean
  lightMode: string
  bpm: number
  startAtMs: number
  lastStartAtMs: number
  leadMs: number
  trackId: string
  bufferReady: boolean
  showRevision: number
  audioUnlocked: boolean
}

interface HostInfo {
  status: string
  nodes: Array<{
    seat: number
    zone: string
    accuracy: number
    lastStartAtMs: number
    audioUnlocked: boolean
  }>
  avgAccuracy: number | null
  playing: boolean
  startAtMs: number
  lightMode: string
  trackKind: string
  trackId: string
  trackDurationMs?: number
  trackReady: boolean
  transfer: { percent: number; readyPeers: number; totalPeers: number; active: boolean } | null
  transportLocal: boolean
  transportP2p: boolean
}

/** Tiny mono 44.1kHz PCM WAV used to exercise the chunked audio transfer. */
function makeWav(seconds = 2, frequency = 440): Buffer {
  const sampleRate = 44_100
  const samples = Math.floor(sampleRate * seconds)
  const dataSize = samples * 2
  const buffer = Buffer.alloc(44 + dataSize)
  buffer.write('RIFF', 0)
  buffer.writeUInt32LE(36 + dataSize, 4)
  buffer.write('WAVE', 8)
  buffer.write('fmt ', 12)
  buffer.writeUInt32LE(16, 16)
  buffer.writeUInt16LE(1, 20)
  buffer.writeUInt16LE(1, 22)
  buffer.writeUInt32LE(sampleRate, 24)
  buffer.writeUInt32LE(sampleRate * 2, 28)
  buffer.writeUInt16LE(2, 32)
  buffer.writeUInt16LE(16, 34)
  buffer.write('data', 36)
  buffer.writeUInt32LE(dataSize, 40)
  for (let index = 0; index < samples; index++) {
    const value = Math.sin((2 * Math.PI * frequency * index) / sampleRate) * 0.3 * 32767
    buffer.writeInt16LE(Math.round(value), 44 + index * 2)
  }
  return buffer
}

async function hostInfo(page: Page): Promise<HostInfo | null> {
  return page.evaluate(() => {
    const debug = window.__CROWDSYNC__
    if (!debug) return null
    const snapshot = debug.getSnapshot()
    if (snapshot.role !== 'host') return null
    return {
      status: snapshot.status,
      nodes: snapshot.nodes.map((node) => ({
        seat: node.seatIndex,
        zone: node.zone,
        accuracy: node.accuracyMs,
        lastStartAtMs: node.lastStartAtMs,
        audioUnlocked: node.audioUnlocked,
      })),
      avgAccuracy: snapshot.avgAccuracyMs,
      playing: snapshot.show.playing,
      startAtMs: snapshot.show.startAtMs,
      lightMode: snapshot.show.lightMode,
      trackKind: snapshot.show.track.kind,
      trackId: snapshot.show.track.id,
      trackDurationMs: snapshot.show.track.durationMs,
      trackReady: snapshot.audio.trackReady,
      transfer: snapshot.audio.transfer
        ? {
            percent: snapshot.audio.transfer.percent,
            readyPeers: snapshot.audio.transfer.readyPeers,
            totalPeers: snapshot.audio.transfer.totalPeers,
            active: snapshot.audio.transfer.active,
          }
        : null,
      transportLocal: snapshot.transportDetail.local,
      transportP2p: snapshot.transportDetail.p2p,
    }
  })
}

async function guestInfo(page: Page): Promise<GuestInfo | null> {
  return page.evaluate(() => {
    const debug = window.__CROWDSYNC__
    if (!debug) return null
    const snapshot = debug.getSnapshot()
    if (snapshot.role !== 'guest') return null
    return {
      status: snapshot.status,
      unlocked: snapshot.unlocked,
      accuracy: snapshot.sync.accuracyMs,
      samples: snapshot.sync.samples,
      seat: snapshot.seatIndex,
      zone: snapshot.zone,
      total: snapshot.totalNodes,
      hostPresent: snapshot.hostPresent,
      playing: snapshot.show.playing,
      lightMode: snapshot.show.lightMode,
      bpm: snapshot.show.bpm,
      startAtMs: snapshot.show.startAtMs,
      lastStartAtMs: snapshot.audio.lastStartAtMs,
      leadMs: snapshot.audio.lastLocalLeadMs,
      trackId: snapshot.show.track.id,
      bufferReady: snapshot.audio.bufferReady,
      showRevision: snapshot.show.revision,
      audioUnlocked: snapshot.audio.unlocked,
    }
  })
}

/** Capture a guest at the moment it is fully locked, avoiding post-poll jitter. */
async function waitForLockedGuest(page: Page): Promise<GuestInfo> {
  const deadline = Date.now() + 30_000
  while (Date.now() < deadline) {
    const info = await guestInfo(page)
    if (info && info.status === 'locked' && info.unlocked && info.accuracy < 15) return info
    await page.waitForTimeout(300)
  }
  throw new Error('guest did not reach a sub-15ms clock lock')
}

test('1 host + 3 guests: discovery, sub-15ms clock lock, synced play and color wave', async ({
  browser,
}) => {
  const context = await browser.newContext()
  const errors: string[] = []
  const pages: Array<{ page: Page; label: string }> = []

  const watch = (page: Page, label: string) => {
    pages.push({ page, label })
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(`[${label}] console: ${message.text()}`)
    })
    page.on('pageerror', (error) => {
      errors.push(`[${label}] pageerror: ${error.message}`)
    })
  }

  const host = await context.newPage()
  watch(host, 'HOST')
  await host.goto(`/host/${ROOM}?transport=local`)
  await expect(host.getByTestId('host-room-code')).toHaveText(ROOM)

  await expect
    .poll(async () => (await hostInfo(host))?.status ?? 'none', { timeout: 20_000 })
    .toBe('ready')

  const guests: Page[] = []
  for (let seat = 1; seat <= 3; seat++) {
    const guest = await context.newPage()
    watch(guest, `GUEST-${seat}`)
    await guest.goto(`/join/${ROOM}?transport=local&seat=${seat}`)
    await expect(guest.getByTestId('unlock-button')).toBeVisible()

    await expect
      .poll(async () => (await guestInfo(guest))?.hostPresent ?? false, { timeout: 20_000 })
      .toBe(true)

    if (seat === 1) {
      await guest.screenshot({ path: 'test-results/guest-unlock.png' })
    }

    await guest.getByTestId('unlock-button').click()
    await expect
      .poll(async () => (await guestInfo(guest))?.unlocked ?? false, { timeout: 20_000 })
      .toBe(true)
    await expect
      .poll(async () => (await guestInfo(guest))?.samples ?? 0, { timeout: 20_000 })
      .toBeGreaterThan(0)

    guests.push(guest)
  }

  // Host roster completeness
  await expect.poll(async () => (await hostInfo(host))?.nodes.length ?? 0).toBe(3)
  await expect(host.getByTestId('node-card')).toHaveCount(3)
  await expect(host.getByTestId('host-node-count')).toContainText('3')

  // Every node independently reaches a sub-15ms lock, correct seat, known swarm size.
  for (const [index, guest] of guests.entries()) {
    const info = await waitForLockedGuest(guest)
    expect(info.accuracy).toBeLessThan(15)
    expect(info.accuracy).toBeGreaterThanOrEqual(0)
    expect(info.audioUnlocked).toBe(true)
    expect(info.seat).toBe(index + 1)
    expect(info.total).toBe(3)
    expect(info.hostPresent).toBe(true)

    const clock = await guest.evaluate(() => window.__CROWDSYNC__?.getClock())
    expect(clock, 'clock diagnostics').toBeTruthy()
    expect(clock?.accuracyMs).toBeLessThan(15)
    expect(clock?.samples).toBeGreaterThan(0)
    expect(clock?.hostNowMs).not.toBeNull()

    await expect(guest.locator('[data-testid="lock-badge"]')).toHaveText(/LOCKED/)
    await expect(guest.locator('[data-testid="guest-seat"]')).toContainText(
      `SEAT #${String(index + 1).padStart(2, '0')}`,
    )
  }

  await expect
    .poll(async () => (await hostInfo(host))?.avgAccuracy ?? 999, { timeout: 20_000 })
    .toBeLessThan(15)
  const hostBefore = await hostInfo(host)
  expect(hostBefore?.transportLocal).toBe(true)
  expect(hostBefore?.transportP2p).toBe(false)
  for (const node of hostBefore?.nodes ?? []) {
    expect(node.accuracy).toBeGreaterThanOrEqual(0)
    expect(node.accuracy).toBeLessThan(15)
    expect(node.audioUnlocked).toBe(true)
  }

  // Reassign zone from the live node grid (click path).
  await host.getByTestId('node-2-zone-right').click()
  await expect
    .poll(async () => (await guestInfo(guests[1]))?.zone ?? '')
    .toBe('RIGHT')
  await expect(host.locator('[data-testid="node-card"][data-seat="2"]')).toHaveAttribute(
    'data-zone',
    'RIGHT',
  )
  await expect(guests[1].locator('[data-testid="guest-zone"]')).toContainText('ZONE: RIGHT')

  // Fire the light matrix and start the synchronized show.
  await host.getByTestId('light-color-wave').click()
  await expect(host.getByTestId('host-root')).toHaveAttribute('data-light-mode', 'color-wave')
  await host.getByTestId('host-play').click()
  await expect
    .poll(async () => (await hostInfo(host))?.playing ?? false, { timeout: 20_000 })
    .toBe(true)

  const hostShow = await hostInfo(host)
  expect(hostShow?.startAtMs).toBeGreaterThan(0)
  expect(hostShow?.lightMode).toBe('color-wave')

  for (const [index, guest] of guests.entries()) {
    await expect
      .poll(
        async () => {
          const info = await guestInfo(guest)
          return info ? `${info.playing}:${info.lightMode}` : 'none'
        },
        { timeout: 20_000 },
      )
      .toBe('true:color-wave')

    const info = await guestInfo(guest)
    expect(info?.startAtMs).toBe(hostShow?.startAtMs)
    expect(info?.lastStartAtMs).toBeGreaterThan(0)
    expect(info?.lastStartAtMs).toBe(hostShow?.startAtMs)
    expect(info?.leadMs).toBeGreaterThan(1000)
    expect(info?.showRevision).toBeGreaterThan(0)

    const canvas = guest.locator('[data-testid="light-canvas"]')
    await expect(canvas).toHaveAttribute('data-light-mode', 'color-wave', { timeout: 10_000 })
    await expect(canvas).toHaveAttribute('data-seat-index', String(index + 1))
    await expect(canvas).toHaveAttribute('data-seat-count', '3')

    const light = await guest.evaluate(() => window.__CROWDSYNC__?.getLight() ?? null)
    expect(light).not.toBeNull()
    expect(light?.mode).toBe('color-wave')
    expect(light?.seatIndex).toBe(index + 1)
    expect(light?.seatCount).toBe(3)
    expect(light?.color).toMatch(/^#[0-9A-F]{6}$/)
  }

  // All three nodes acknowledged the play command and armed their audio.
  await expect
    .poll(
      async () => {
        const info = await hostInfo(host)
        return info?.nodes.length === 3 && info.nodes.every((node) => node.lastStartAtMs > 0)
      },
      { timeout: 20_000 },
    )
    .toBe(true)

  // Spatial pixel mapping: same show phase, distinct per-seat colors.
  const lights = await Promise.all(
    guests.map((guest) => guest.evaluate(() => window.__CROWDSYNC__?.getLight() ?? null)),
  )
  const colors = new Set(lights.map((light) => light?.color))
  expect(colors.size).toBe(3)
  const phases = lights.map((light) => light?.phase ?? 0)
  expect(Math.max(...phases) - Math.min(...phases)).toBeLessThan(0.35)

  // Chunked MP3/WAV transfer: host decodes, broadcasts base64 chunks, guests ACK.
  const wavName = 'crowdsync-test.wav'
  await host.getByTestId('host-file-input').setInputFiles({
    name: wavName,
    mimeType: 'audio/wav',
    buffer: makeWav(),
  })
  await expect
    .poll(async () => (await hostInfo(host))?.trackKind ?? '', { timeout: 20_000 })
    .toBe('upload')
  const uploaded = await hostInfo(host)
  expect(uploaded?.trackReady).toBe(true)
  expect(uploaded?.trackId).toMatch(/^upload-/)
  expect(uploaded?.trackDurationMs).toBeGreaterThan(1_800)

  for (const guest of guests) {
    await expect
      .poll(
        async () => {
          const info = await guestInfo(guest)
          return info && info.trackId === uploaded?.trackId && info.bufferReady
            ? 'ready'
            : 'waiting'
        },
        { timeout: 30_000 },
      )
      .toBe('ready')
  }

  await expect
    .poll(
      async () => {
        const info = await hostInfo(host)
        if (!info?.transfer) return 'none'
        return `${info.transfer.percent}:${info.transfer.readyPeers}:${info.transfer.totalPeers}`
      },
      { timeout: 30_000 },
    )
    .toBe('100:3:3')

  await host.getByTestId('host-play').click()
  await expect
    .poll(
      async () => {
        const info = await hostInfo(host)
        return `${info?.playing}:${info?.trackKind}`
      },
      { timeout: 20_000 },
    )
    .toBe('true:upload')
  const uploadedShow = await hostInfo(host)
  expect(uploadedShow?.startAtMs).toBeGreaterThan(0)

  for (const guest of guests) {
    await expect
      .poll(
        async () => {
          const info = await guestInfo(guest)
          return info?.lastStartAtMs === uploadedShow?.startAtMs ? 'armed' : 'waiting'
        },
        { timeout: 20_000 },
      )
      .toBe('armed')
  }

  // QR modal is present and dismissible.
  await host.getByTestId('host-room-code').click()
  await expect(host.getByTestId('qr-modal')).toBeVisible()
  await host.keyboard.press('Escape')
  await expect(host.getByTestId('qr-modal')).toHaveCount(0)

  await host.bringToFront()
  await host.screenshot({ path: 'test-results/host-console.png', fullPage: true })
  await guests[1].bringToFront()
  await guests[1].mouse.click(10, 10)
  await guests[1].screenshot({ path: 'test-results/guest-node.png' })

  if (errors.length > 0) {
    console.error('Captured console/page errors:\n' + errors.join('\n'))
  }
  expect(errors).toEqual([])

  await context.close()
})
