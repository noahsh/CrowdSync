import { Link } from 'react-router-dom'

export function BrandMark({ className = 'h-9 w-9' }: { className?: string }) {
  return (
    <svg viewBox="0 0 48 48" className={className} aria-hidden="true">
      <defs>
        <linearGradient id="brand-cyan" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#00F0FF" />
          <stop offset="1" stopColor="#00F0FF" stopOpacity=".35" />
        </linearGradient>
        <linearGradient id="brand-magenta" x1="0" y1="1" x2="1" y2="0">
          <stop offset="0" stopColor="#FF0055" />
          <stop offset="1" stopColor="#FF0055" stopOpacity=".45" />
        </linearGradient>
      </defs>
      <circle cx="24" cy="24" r="19" stroke="url(#brand-cyan)" strokeWidth="1.2" fill="none" />
      <circle cx="24" cy="24" r="11.5" stroke="url(#brand-magenta)" strokeWidth="1.6" fill="none" />
      <circle cx="24" cy="24" r="3.2" fill="#00F0FF" />
      <circle cx="24" cy="24" r="3.2" fill="#00F0FF" opacity=".35">
        <animate attributeName="r" values="3.2;7.5;3.2" dur="2.8s" repeatCount="indefinite" />
        <animate attributeName="opacity" values=".45;0;.45" dur="2.8s" repeatCount="indefinite" />
      </circle>
      <path
        d="M24 4v6M24 38v6M4 24h6M38 24h6M9.8 9.8l4.2 4.2M34 34l4.2 4.2M38.2 9.8 34 14M14 34l-4.2 4.2"
        stroke="#00F0FF"
        strokeWidth="1.2"
        strokeLinecap="round"
        opacity=".55"
      />
    </svg>
  )
}

export function Brand({ to = '/', compact = false }: { to?: string; compact?: boolean }) {
  return (
    <Link to={to} className="group inline-flex items-center gap-3">
      <BrandMark className="h-9 w-9 shrink-0 transition-transform duration-300 group-hover:rotate-12 group-hover:scale-105" />
      <div className="leading-none">
        <div className="font-display text-[17px] font-bold tracking-[0.26em] text-white">
          CROWD<span className="text-neon-cyan">SYNC</span>
        </div>
        {!compact && (
          <div className="telemetry mt-1.5">Synchronized array · v1.0</div>
        )}
      </div>
    </Link>
  )
}
