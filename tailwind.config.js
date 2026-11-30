/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        obsidian: '#07080D',
        void: '#04050A',
        panel: '#0B0D18',
        slate: {
          950: '#0A0C14',
        },
        neon: {
          cyan: '#00F0FF',
          magenta: '#FF0055',
          amber: '#FFB800',
          lime: '#B6FF3C',
          violet: '#8B5CFF',
        },
      },
      fontFamily: {
        mono: [
          '"JetBrains Mono Variable"',
          '"Cascadia Code"',
          '"SFMono-Regular"',
          'Menlo',
          'Consolas',
          '"Liberation Mono"',
          'monospace',
        ],
        display: [
          '"Space Grotesk Variable"',
          '"Bahnschrift"',
          '"DIN Alternate"',
          '"Inter"',
          'system-ui',
          'sans-serif',
        ],
        sans: [
          '"Space Grotesk Variable"',
          '"Inter"',
          'system-ui',
          'sans-serif',
        ],
      },
      boxShadow: {
        'neon-cyan': '0 0 0 1px rgba(0,240,255,.35), 0 0 24px -4px rgba(0,240,255,.45)',
        'neon-magenta': '0 0 0 1px rgba(255,0,85,.35), 0 0 24px -4px rgba(255,0,85,.45)',
        panel: '0 24px 80px -32px rgba(0,0,0,.9), inset 0 1px 0 rgba(255,255,255,.04)',
      },
      backgroundImage: {
        'grid-faint':
          'linear-gradient(rgba(0,240,255,.045) 1px, transparent 1px), linear-gradient(90deg, rgba(0,240,255,.045) 1px, transparent 1px)',
        'radial-cyan': 'radial-gradient(circle at center, rgba(0,240,255,.18), transparent 65%)',
      },
      backgroundSize: {
        grid: '42px 42px',
      },
      opacity: Object.fromEntries(
        Array.from({ length: 101 }, (_, value) => [String(value), String(value / 100)]),
      ),
      keyframes: {
        'pulse-lock': {
          '0%, 100%': { opacity: '1' },
          '50%': { opacity: '.35' },
        },
        scan: {
          '0%': { transform: 'translateY(-100%)' },
          '100%': { transform: 'translateY(100vh)' },
        },
        'slide-up': {
          '0%': { opacity: '0', transform: 'translateY(14px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
        'meter-bar': {
          '0%': { transform: 'scaleY(.15)' },
          '100%': { transform: 'scaleY(1)' },
        },
        shimmer: {
          '0%': { backgroundPosition: '200% 0' },
          '100%': { backgroundPosition: '-200% 0' },
        },
      },
      animation: {
        'pulse-lock': 'pulse-lock 2.4s ease-in-out infinite',
        scan: 'scan 9s linear infinite',
        'slide-up': 'slide-up .45s cubic-bezier(.2,.8,.2,1) both',
        shimmer: 'shimmer 2.5s linear infinite',
      },
    },
  },
  plugins: [],
}
