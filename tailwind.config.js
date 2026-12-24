/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './overlay.html', './src/renderer/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        // Neutral surfaces and one accent, so the only colourful thing on screen is the orb.
        slate: {
          50: '#f4f5f7', 100: '#e8eaee', 200: '#d5d8de', 300: '#bcc1ca', 400: '#a0a6b2', 500: '#7f8694',
          600: '#5a606c', 700: '#454a53', 800: '#2a2d33', 900: '#1f2228', 950: '#16181d',
        },
        sky: { 200: '#c9d7ff', 300: '#a6bfff', 400: '#7ea2ff', 500: '#1f5eff', 600: '#1a50d9' },
        ink: '#090b10',
        panel: '#111520',
        edge: '#232a3b',
        cyanGlow: '#38bdf8',
        violetGlow: '#a78bfa',
        emeraldGlow: '#34d399',
        amberGlow: '#fbbf24',
      },
      fontFamily: {
        sans: ['Geist Variable', 'Inter', 'Segoe UI', 'system-ui', 'sans-serif'],
        mono: ['JetBrains Mono', 'Cascadia Code', 'monospace'],
      },
    },
  },
  plugins: [],
};
