/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
        display: ['Orbitron', 'Inter', 'sans-serif'],
        mono: ['JetBrains Mono', 'ui-monospace', 'monospace'],
      },
      colors: {
        atlas: {
          bg: '#050814',
          panel: '#0a1122',
          border: '#1e3252',
          cyan: '#22d3ee',
          blue: '#3b82f6',
        },
      },
    },
  },
  plugins: [],
};
