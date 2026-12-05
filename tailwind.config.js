/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./App.tsx",
    "./index.tsx",
    "./utils.ts",
    "./components/**/*.{js,ts,jsx,tsx}",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        bordeaux: {
          50: '#fdf2f4',
          100: '#fce7eb',
          200: '#f9d0d9',
          300: '#f4a9ba',
          400: '#ec7994',
          500: '#df4d72',
          600: '#cb2d59',
          700: '#a91e47',
          800: '#881337',
          900: '#721130',
          950: '#45071b',
        },
        ivory: {
          50: '#faf8f5',
          100: '#f4efe6',
          200: '#e8decb',
        },
        lin: {
          100: '#f3efe9',
          200: '#e6dfd5',
          300: '#d5cabe',
          400: '#b8a99a',
        },
        champagne: {
          100: '#fef6e4',
          300: '#f3d08a',
          400: '#e7b556',
          500: '#d49a2a',
          600: '#a67418',
        },
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
        serif: ['"Cormorant Garamond"', 'Georgia', 'serif'],
      },
    },
  },
  plugins: [],
};
