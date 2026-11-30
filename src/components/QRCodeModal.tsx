import { useEffect, useState } from 'react'
import { QRCodeSVG } from 'qrcode.react'
import { CheckIcon, CloseIcon, CopyIcon, QrIcon, WarningIcon } from './icons'
import { BrandMark } from './Brand'

export function QRCodeModal({
  open,
  onClose,
  url,
  roomId,
}: {
  open: boolean
  onClose: () => void
  url: string
  roomId: string
}) {
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (!open) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, onClose])

  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 1800)
    return () => clearTimeout(timer)
  }, [copied])

  if (!open) return null

  const localOnly = ['localhost', '127.0.0.1', '::1'].includes(window.location.hostname)

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
    } catch {
      setCopied(false)
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-md"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
      data-testid="qr-modal"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Join CrowdSync room"
        className="glass-panel glass-panel-cyan relative w-full max-w-md animate-slide-up p-5 sm:p-6"
      >
        <button
          type="button"
          onClick={onClose}
          className="absolute right-4 top-4 rounded-lg border border-white/10 p-2 text-white/50 transition hover:border-white/25 hover:text-white"
          aria-label="Close QR code"
        >
          <CloseIcon className="h-4 w-4" />
        </button>

        <div className="flex items-center gap-3">
          <BrandMark className="h-10 w-10" />
          <div>
            <div className="telemetry text-neon-cyan">Instant node pairing</div>
            <h2 className="mt-1 font-display text-lg font-semibold tracking-[0.16em] text-white">
              SCAN TO JOIN
            </h2>
          </div>
        </div>

        <div className="mt-5 rounded-2xl bg-white p-3 shadow-[0_0_60px_-12px_rgba(0,240,255,.45)]">
          <div className="flex items-center justify-center rounded-xl border border-black/5 bg-white p-2">
            <QRCodeSVG
              value={url}
              size={244}
              level="M"
              marginSize={2}
              bgColor="#FFFFFF"
              fgColor="#07080D"
              title={`Join CrowdSync room ${roomId}`}
            />
          </div>
        </div>

        <div className="mt-5 flex items-center justify-between gap-3">
          <div>
            <div className="telemetry">Room code</div>
            <div className="mt-1 font-display text-2xl font-bold tracking-[0.35em] text-neon-cyan text-glow-cyan">
              {roomId}
            </div>
          </div>
          <div className="text-right">
            <div className="telemetry">Nodes</div>
            <div className="mt-1 flex items-center justify-end gap-1.5 text-[11px] text-white/60">
              <QrIcon className="h-3.5 w-3.5 text-neon-cyan" />
              NO APP INSTALL
            </div>
          </div>
        </div>

        <p className="mt-4 break-all rounded-lg border border-white/[0.07] bg-black/30 px-3 py-2 text-[10px] leading-relaxed text-white/40">
          {url}
        </p>

        {localOnly && (
          <div className="mt-3 flex items-start gap-2 rounded-lg border border-neon-amber/25 bg-neon-amber/[0.06] px-3 py-2 text-[9px] leading-4 text-neon-amber/80">
            <WarningIcon className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>
              This QR points at <strong>localhost</strong>. Phones cannot reach it — open the
              console via your LAN IP, or deploy over HTTPS, then show this QR again.
            </span>
          </div>
        )}

        <div className="mt-4 grid grid-cols-2 gap-2">
          <button type="button" className="btn-cyan" onClick={() => void copy()}>
            {copied ? <CheckIcon className="h-4 w-4" /> : <CopyIcon className="h-4 w-4" />}
            {copied ? 'Copied' : 'Copy link'}
          </button>
          <a className="btn-ghost" href={url} target="_blank" rel="noreferrer">
            Open guest
          </a>
        </div>

        <p className="mt-4 text-center text-[10px] leading-relaxed text-white/30">
          Camera scan or link both work. Phones must be able to reach this host origin.
        </p>
      </div>
    </div>
  )
}
