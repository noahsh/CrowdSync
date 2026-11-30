import { useEffect, useRef } from 'react'
import type { HostSession } from '../core/hostSession'
import { rgbToCss } from '../core/showMath'

/**
 * Real-time host master spectrum. Reads the same AnalyserNode that powers the
 * audio-reactive light mode, so this is live telemetry, not decoration.
 */
export function SpectrumVisualizer({
  session,
  palette,
  active,
  className = '',
  bars = 64,
}: {
  session: HostSession
  palette: string[]
  active: boolean
  className?: string
  bars?: number
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const paletteKey = palette.join('|')

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const context = canvas.getContext('2d')
    if (!context) return

    const colors = paletteKey.split('|').filter(Boolean)
    const fallbacks = ['#00F0FF', '#8B5CFF', '#FF0055', '#FFB800']
    if (colors.length === 0) colors.push(...fallbacks)
    while (colors.length < 3) colors.push(fallbacks[colors.length % fallbacks.length])

    const peaks = new Float32Array(bars)
    let raf = 0
    let lastDraw = 0
    let disposed = false

    const resize = () => {
      const rect = canvas.getBoundingClientRect()
      const dpr = Math.min(2, window.devicePixelRatio || 1)
      const width = Math.max(1, Math.round(rect.width * dpr))
      const height = Math.max(1, Math.round(rect.height * dpr))
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width
        canvas.height = height
      }
    }

    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null
    observer?.observe(canvas)
    resize()

    const draw = (time: number) => {
      if (disposed) return
      raf = requestAnimationFrame(draw)
      if (time - lastDraw < 32) return
      lastDraw = time

      const width = canvas.width
      const height = canvas.height
      if (width < 2 || height < 2) return

      const dpr = Math.min(2, window.devicePixelRatio || 1)
      context.clearRect(0, 0, width, height)

      // faint horizontal scale
      context.fillStyle = 'rgba(255,255,255,.045)'
      for (const fraction of [0.25, 0.5, 0.75]) {
        context.fillRect(0, Math.round(height * fraction), width, Math.max(1, Math.round(dpr * 0.5)))
      }

      const spectrum = session.getAudioEngine().getSpectrumData()
      const live = spectrum !== null
      // Most musical energy sits below ~6 kHz; spread that range across the
      // whole console strip so the visual fills the panel.
      const binLimit = spectrum
        ? Math.min(spectrum.length - 1, Math.max(48, Math.round(spectrum.length * 0.26)))
        : 0
      const slot = width / bars
      const gap = Math.max(1, slot * 0.34)
      const barWidth = Math.max(1, slot - gap)
      const minBar = Math.max(1, height * 0.025)

      const gradient = context.createLinearGradient(0, height, 0, 0)
      colors.forEach((color, index) => {
        gradient.addColorStop(
          index / Math.max(1, colors.length - 1),
          rgbToCss(color, live ? 0.96 : 0.52),
        )
      })

      context.save()
      context.shadowBlur = live ? 16 * dpr : 4 * dpr
      context.shadowColor = live ? rgbToCss(colors[0], 0.65) : 'rgba(0,240,255,.18)'
      context.fillStyle = gradient

      const points: Array<[number, number]> = []
      for (let index = 0; index < bars; index++) {
        let value: number
        if (spectrum) {
          const normalized = index / (bars - 1)
          const bin = Math.min(binLimit, Math.floor(Math.pow(normalized, 1.35) * binLimit))
          const near = spectrum[Math.min(binLimit, bin + 1)] ?? 0
          value = Math.pow(Math.max(spectrum[bin] ?? 0, near * 0.85) / 255, 1.18)
          // perceptual tilt: keep the high end visible without lying about peaks
          value *= 0.7 + normalized * 0.55
        } else {
          const idle = Math.sin(time / 900 + index * 0.43) * 0.5 + 0.5
          value = active ? 0.045 + idle * 0.06 : 0.035 + idle * 0.035
        }
        value = Math.max(0, Math.min(1, value))

        peaks[index] = Math.max(value, peaks[index] * 0.91)
        const barHeight = Math.max(minBar, value * height * 0.9)
        const x = index * slot + gap / 2
        const y = height - barHeight
        const radius = Math.min(barWidth / 2, 3 * dpr)
        context.beginPath()
        context.roundRect(x, y, barWidth, barHeight, [radius, radius, 0, 0])
        context.fill()

        const peakY = height - Math.max(minBar, peaks[index] * height * 0.9)
        context.fillStyle = 'rgba(255,255,255,.36)'
        context.fillRect(x, peakY, barWidth, Math.max(1, dpr))
        context.fillStyle = gradient
        points.push([x + barWidth / 2, y])
      }
      context.restore()

      // A faint full-width baseline keeps the strip reading as an instrument
      // even while the low end is quiet.
      context.save()
      context.strokeStyle = rgbToCss(colors[0], 0.22)
      context.lineWidth = Math.max(1, dpr)
      context.beginPath()
      context.moveTo(0, height - 1)
      context.lineTo(width, height - 1)
      context.stroke()
      context.restore()

      if (live) {
        context.beginPath()
        points.forEach(([x, y], index) => {
          if (index === 0) context.moveTo(x, y)
          else context.lineTo(x, y)
        })
        context.strokeStyle = 'rgba(255,255,255,.34)'
        context.lineWidth = Math.max(1, dpr)
        context.stroke()
      }

      context.fillStyle = 'rgba(255,255,255,.14)'
      context.fillRect(0, height - Math.max(1, dpr), width, Math.max(1, dpr))
    }

    raf = requestAnimationFrame(draw)
    return () => {
      disposed = true
      cancelAnimationFrame(raf)
      observer?.disconnect()
    }
  }, [session, paletteKey, active, bars])

  return <canvas ref={canvasRef} className={`block h-full w-full ${className}`} aria-hidden="true" />
}
