/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        obsidian: {
          950: '#04070f',
          900: '#070b16',
          850: '#0b1120',
          800: '#10182b',
          700: '#18233c',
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
        glass: '0 8px 32px rgba(2, 6, 23, 0.55), inset 0 1px 0 rgba(255, 255, 255, 0.08)',
        'glass-lg': '0 20px 60px rgba(2, 6, 23, 0.7), inset 0 1px 0 rgba(255, 255, 255, 0.11)',
        'play-btn': '0 10px 30px rgba(34, 211, 238, 0.25), 0 4px 14px rgba(139, 92, 246, 0.22), inset 0 1px 0 rgba(255, 255, 255, 0.35)',
      },
      backdropBlur: {
        xs: '4px',
      },
    },
  },
  plugins: [],
};
