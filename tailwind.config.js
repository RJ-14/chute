/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './overlay.html', './src/renderer/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        ink: '#090b10',
        panel: '#111520',
        edge: '#232a3b',
        cyanGlow: '#38bdf8',
        violetGlow: '#a78bfa',
        emeraldGlow: '#34d399',
        amberGlow: '#fbbf24',
      },
      fontFamily: {
        sans: ['Inter', 'Segoe UI', 'system-ui', 'sans-serif'],
        mono: ['JetBrains Mono', 'Cascadia Code', 'monospace'],
      },
    },
  },
  plugins: [],
};
