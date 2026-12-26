/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        tomato: {
          50: '#fff1f0',
          100: '#ffe1de',
          200: '#ffc7c1',
          300: '#ffa096',
          400: '#ff6959',
          500: '#f5422f',
          600: '#e22a16',
          700: '#be200e',
          800: '#9d1e10',
          900: '#821f14',
        },
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'sans-serif'],
      },
      boxShadow: {
        card: '0 1px 2px rgba(15, 23, 42, 0.04), 0 4px 12px rgba(15, 23, 42, 0.04)',
      },
    },
  },
  plugins: [],
};
