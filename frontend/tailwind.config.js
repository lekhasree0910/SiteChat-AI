/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'ui-sans-serif', 'system-ui', '-apple-system', 'sans-serif'],
        mono: ['JetBrains Mono', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      colors: {
        // Neon red / electric crimson accent palette (inspired by AIVANCE reference)
        brand: {
          50: '#fff1f2',
          100: '#ffe4e6',
          200: '#fecdd3',
          300: '#fda4af',
          400: '#ff5263',
          500: '#ff2e3b',
          600: '#e51d2e',
          700: '#c41425',
          800: '#a11220',
          900: '#841421',
          950: '#49050d',
        },
        obsidian: {
          950: '#070709',
          900: '#0b0b0e',
          850: '#101015',
          800: '#15151b',
          750: '#1b1b23',
        },
      },
      boxShadow: {
        'neon-red': '0 0 24px rgba(255, 46, 59, 0.45)',
        'neon-red-lg': '0 0 42px rgba(255, 46, 59, 0.35)',
        'neon-red-sm': '0 0 14px rgba(255, 46, 59, 0.35)',
        'glass-dark':
          '0 12px 40px -12px rgba(0, 0, 0, 0.65), inset 0 1px 0 rgba(255, 255, 255, 0.08)',
        'glass-light':
          '0 12px 36px -14px rgba(15, 23, 42, 0.14), inset 0 1px 0 rgba(255, 255, 255, 0.9)',
      },
      animation: {
        'pulse-subtle': 'pulse 2.5s cubic-bezier(0.4, 0, 0.6, 1) infinite',
        'fade-in': 'fadeIn 0.25s ease-out',
        'float-slow': 'floatSlow 5s ease-in-out infinite',
        'float-delayed': 'floatDelayed 6s ease-in-out infinite',
        'float-mid': 'floatSlow 4.5s ease-in-out 0.8s infinite',
        'glow-pulse': 'glowPulse 3.5s ease-in-out infinite',
      },
      keyframes: {
        fadeIn: {
          '0%': { opacity: '0', transform: 'translateY(6px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
        floatSlow: {
          '0%, 100%': { transform: 'translateY(0px)' },
          '50%': { transform: 'translateY(-10px)' },
        },
        floatDelayed: {
          '0%, 100%': { transform: 'translateY(0px)' },
          '50%': { transform: 'translateY(-7px)' },
        },
        glowPulse: {
          '0%, 100%': { opacity: '0.55' },
          '50%': { opacity: '0.95' },
        },
      },
    },
  },
  plugins: [],
};
