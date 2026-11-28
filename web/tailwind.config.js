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
          border: 'rgb(var(--zb-border) / <alpha-value>)',
          muted: 'rgb(var(--zb-text-muted) / <alpha-value>)'
        },
        primary: {
          50: '#ecfdf5',
          500: '#10b981',
          600: '#059669',
          700: '#047857'
        },
        accent: {
          cyan: '#06b6d4',
          emerald: '#10b981',
          rose: '#f43f5e',
          amber: '#f59e0b',
          indigo: '#6366f1'
        }
      },
      fontFamily: {
        sans: ['Vazirmatn', 'Inter', 'system-ui', 'sans-serif'],
      }
    },
  },
  plugins: [],
}
