/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  darkMode: 'class',
  theme: {
    screens: {
      sm: '640px',
      // The desktop layout, and everything else. Keep md equal to DESKTOP_QUERY in src/utils/screen.ts.
      md: { raw: '(min-width: 960px), (min-width: 768px) and (min-height: 501px), (min-width: 768px) and (pointer: fine)' },
      phone: { raw: '(max-width: 767.98px), (max-width: 959.98px) and (max-height: 500.98px) and (pointer: coarse)' },
      lg: '1024px',
      xl: '1280px',
      '2xl': '1536px',
    },
    extend: {
      colors: {
        apple: {
          yellow: '#213A50', // Kyoto Deep Indigo Blue
          yellowHover: '#172A3C', // Deep Indigo Hover
          yellowLight: '#E8F1F7', // Soft Kyoto Blue Tint
          sidebarBg: '#EFE7D8', // Warm parchment sidebar
          sidebarDark: '#101720', // Kyoto midnight slate
          listBg: '#F6EFE4', // Parchment list
          listDark: '#16202A', // Kyoto twilight list
          editorBg: '#FAF6EF', // Stationery cream
          editorDark: '#131B24', // Kyoto night canvas
          border: '#DFD3C0', // Warm washi border
          borderDark: '#223344', // Slate border
          textMuted: '#6E7E8E', // Slate muted text
          selected: '#E5DCCB', // Parchment selected
          selectedDark: '#233242' // Slate selected
        },
        kyoto: {
          indigo: '#213A50',
          indigoHover: '#172A3C',
          slate: '#395060',
          slateLight: '#4B708B',
          cream: '#FAF6EF',
          creamDark: '#EFE7D8',
          border: '#DFD3C0',
          lantern: '#D4A359',
          // Phone screens: cards on a tinted page
          page: '#EFE7D8',
          pageDark: '#101720',
          card: '#FDFAF4',
          cardDark: '#1B2632',
          line: '#E6DCCB',
          lineDark: '#2A3846',
          ink: '#1C2B36',
          inkDark: '#E8EEF3',
          muted: '#4F6275',
          mutedDark: '#9DB0C2',
          soft: '#6E7B88',
          softDark: '#8195A8',
          lift: '#213A50',
          liftDark: '#2C4A66',
          night: '#131B24',
          nightCard: '#1C2733',
          nightBorder: '#223344',
        }
      },
      fontFamily: {
        sans: [
          '-apple-system',
          'BlinkMacSystemFont',
          '"Segoe UI"',
          'Roboto',
          'Helvetica',
          'Arial',
          'sans-serif'
        ]
      }
    },
  },
  plugins: [],
}

