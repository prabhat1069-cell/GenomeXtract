/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        forest: {
          50: '#f0f7f3',
          100: '#d9ece1',
          200: '#b6dac6',
          300: '#86bfa1',
          400: '#539e79',
          500: '#31805b',
          600: '#216547',
          700: '#1b523a',
          800: '#17412f',
          900: '#133628',
          950: '#0a1e16',
        },
      },
      fontFamily: {
        sans: ['"Segoe UI"', 'Inter', 'system-ui', '-apple-system', 'sans-serif'],
        mono: ['"Cascadia Code"', '"Consolas"', 'ui-monospace', 'monospace'],
      },
    },
  },
  plugins: [],
};

