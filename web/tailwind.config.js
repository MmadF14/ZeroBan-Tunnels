/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        dark: {
          bg: 'rgb(var(--zb-bg) / <alpha-value>)',
          surface: 'rgb(var(--zb-surface) / <alpha-value>)',
          card: 'rgb(var(--zb-card) / <alpha-value>)',
          elevated: 'rgb(var(--zb-elevated) / <alpha-value>)',
          border: 'rgb(var(--zb-border) / <alpha-value>)',
          muted: 'rgb(var(--zb-text-muted) / <alpha-value>)'
        },
        primary: {
          50: '#ecfdf5',
          100: '#d1fae5',
          400: '#34d399',
          500: '#10b981',
          600: '#059669',
          700: '#047857'
        },
        accent: {
          cyan: '#06b6d4',
          emerald: '#10b981',
          rose: '#f43f5e',
          amber: '#f59e0b',
          indigo: '#6366f1',
          violet: '#8b5cf6'
        }
      },
      fontFamily: {
        sans: ['Vazirmatn', 'Plus Jakarta Sans', 'system-ui', 'sans-serif'],
        mono: ['JetBrains Mono', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      boxShadow: {
        'glow-emerald': '0 0 24px -4px rgba(16, 185, 129, 0.28), 0 0 8px -2px rgba(16, 185, 129, 0.18)',
        'glow-cyan': '0 0 24px -4px rgba(6, 182, 212, 0.28), 0 0 8px -2px rgba(6, 182, 212, 0.18)',
        'glow-amber': '0 0 24px -4px rgba(245, 158, 11, 0.25)',
        'glow-rose': '0 0 24px -4px rgba(244, 63, 94, 0.25)',
        'bento': '0 1px 2px rgba(0,0,0,0.04), 0 8px 24px -4px rgba(0,0,0,0.12)',
        'bento-dark': '0 0 0 1px rgba(255,255,255,0.05), 0 12px 32px -8px rgba(0,0,0,0.6)',
      },
      keyframes: {
        'float-slow': {
          '0%, 100%': { transform: 'translateY(0px) scale(1)' },
          '50%': { transform: 'translateY(-8px) scale(1.02)' },
        },
        'shimmer': {
          '0%': { transform: 'translateX(-100%)' },
          '100%': { transform: 'translateX(100%)' },
        },
        'packet-flow': {
          '0%': { strokeDashoffset: '48' },
          '100%': { strokeDashoffset: '0' },
        },
        'packet-flow-rev': {
          '0%': { strokeDashoffset: '0' },
          '100%': { strokeDashoffset: '48' },
        },
        'pulse-ring': {
          '0%': { transform: 'scale(0.85)', opacity: '0.8' },
          '70%, 100%': { transform: 'scale(1.9)', opacity: '0' },
        },
        'slide-up-fade': {
          '0%': { opacity: '0', transform: 'translateY(8px) scale(0.99)' },
          '100%': { opacity: '1', transform: 'translateY(0) scale(1)' },
        },
      },
      animation: {
        'float-slow': 'float-slow 6s ease-in-out infinite',
        'shimmer': 'shimmer 2.4s infinite',
        'packet-flow': 'packet-flow 1.4s linear infinite',
        'packet-flow-rev': 'packet-flow-rev 1.4s linear infinite',
        'pulse-ring': 'pulse-ring 2s cubic-bezier(0.215, 0.61, 0.355, 1) infinite',
        'slide-up-fade': 'slide-up-fade 0.28s cubic-bezier(0.16, 1, 0.3, 1) forwards',
      }
    },
  },
  plugins: [],
}
