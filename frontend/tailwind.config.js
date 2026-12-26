/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        cream: {
          50: '#FAF7F2',
          100: '#F4EFE6',
          200: '#EAE1D3',
          300: '#DDD0BD',
          400: '#C4B39B',
        },
        ink: {
          900: '#1F1A17',
          800: '#2E2722',
          700: '#463E37',
          600: '#5E544B',
          500: '#786D62',
          400: '#9A8F83',
        },
        tomato: {
          50: '#FFF4F1',
          100: '#FFE5DE',
          200: '#FFCAC0',
          300: '#FFA191',
          400: '#F86B56',
          500: '#EA4B35',
          600: '#D93520',
          700: '#B82816',
          800: '#962214',
          900: '#7A2015',
        },
        saffron: {
          50: '#FFF8EB',
          100: '#FEECC8',
          200: '#FCD58C',
          300: '#FABD4D',
          400: '#F5A623',
          500: '#F08C00',
          600: '#D97706',
          700: '#B45309',
        },
      },
      fontFamily: {
        sans: [
          'Inter',
          'system-ui',
          '-apple-system',
          'BlinkMacSystemFont',
          'Segoe UI',
          'sans-serif',
        ],
        display: [
          'Plus Jakarta Sans',
          'Inter',
          'system-ui',
          '-apple-system',
          'sans-serif',
        ],
      },
      boxShadow: {
        card: '0 1px 2px rgba(31, 26, 23, 0.04), 0 6px 20px rgba(31, 26, 23, 0.05)',
        elevated: '0 4px 12px rgba(31, 26, 23, 0.06), 0 16px 36px rgba(31, 26, 23, 0.08)',
        warm: '0 8px 24px -6px rgba(217, 53, 32, 0.28)',
      },
      borderRadius: {
        '2xl': '1rem',
        '3xl': '1.5rem',
      },
    },
  },
  plugins: [],
};
