/**
 * Page-level atmosphere. Purely decorative; never captures pointer events.
 * Intentionally uses only fixed layers so large pages stay visually deep.
 */
export function Backdrop({ variant = 'host' }: { variant?: 'landing' | 'host' | 'simulator' }) {
  const landing = variant === 'landing'
  const simulator = variant === 'simulator'

  return (
    <div className="pointer-events-none fixed inset-0 z-0 overflow-hidden" aria-hidden="true">
      <div className="absolute inset-0 bg-[#07080D]" />
      <div className="stage-grid absolute inset-0 opacity-50 [mask-image:linear-gradient(to_bottom,black,transparent_92%)]" />

      {!simulator && (
        <>
          <div
            className={`aurora absolute ${
              landing
                ? '-right-[16%] -top-[28%] h-[780px] w-[780px] bg-[radial-gradient(circle,rgba(0,240,255,.18),rgba(0,240,255,.02)_58%,transparent_72%)] animate-aurora'
                : '-right-[10%] -top-[32%] h-[680px] w-[680px] bg-[radial-gradient(circle,rgba(0,240,255,.12),transparent_70%)] animate-aurora'
            }`}
          />
          <div
            className={`aurora absolute ${
              landing
                ? 'left-[-18%] top-[14%] h-[640px] w-[640px] bg-[radial-gradient(circle,rgba(255,0,85,.1),transparent_68%)] animate-aurora-slow'
                : 'left-[-18%] top-[22%] h-[560px] w-[560px] bg-[radial-gradient(circle,rgba(255,0,85,.07),transparent_70%)] animate-aurora-slow'
            }`}
          />
        </>
      )}

      {landing && (
        <>
          <div className="aurora animate-aurora-slow absolute bottom-[-24%] left-[34%] h-[600px] w-[700px] bg-[radial-gradient(circle,rgba(139,92,255,.1),transparent_68%)]" />
          <div className="absolute left-1/2 top-0 h-[520px] w-[1100px] -translate-x-1/2 bg-[radial-gradient(ellipse_at_top,rgba(0,240,255,.09),transparent_65%)]" />
        </>
      )}

      <div className="grain-overlay absolute inset-0 opacity-[0.05]" />
      <div className="absolute inset-0 bg-[linear-gradient(180deg,rgba(7,8,13,.15),rgba(7,8,13,.5)_60%,#07080D)] opacity-70" />
      <div className="animated-hairline absolute inset-x-[18%] top-0 h-px opacity-45" />
    </div>
  )
}
