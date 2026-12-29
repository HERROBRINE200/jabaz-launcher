/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        obsidian: {
          950: '#03060d',
          900: '#070c18',
          850: '#0b1224',
          800: '#101a32',
          700: '#182544',
        },
        accent: {
          cyan: '#22d3ee',
          blue: '#3b82f6',
          violet: '#8b5cf6',
        },
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'Segoe UI', 'sans-serif'],
        display: ['Space Grotesk', 'Inter', 'system-ui', 'sans-serif'],
        mono: ['JetBrains Mono', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      boxShadow: {
        glass: '0 10px 36px rgba(2, 6, 23, 0.58), inset 0 1px 0 rgba(255, 255, 255, 0.10)',
        'glass-lg': '0 24px 64px rgba(2, 6, 23, 0.76), inset 0 1px 0 rgba(255, 255, 255, 0.14)',
        'play-btn': '0 14px 36px rgba(34, 211, 238, 0.30), 0 6px 20px rgba(139, 92, 246, 0.25), inset 0 1.5px 0 rgba(255, 255, 255, 0.45)',
      },
      backdropBlur: {
        xs: '4px',
      },
      transitionDuration: {
        250: '250ms',
      },
    },
  },
  plugins: [],
};
