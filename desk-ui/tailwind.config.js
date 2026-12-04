/** @type {import('tailwindcss').Config} */
export default {
  darkMode: ["class"],
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"IBM Plex Sans"', "system-ui", "sans-serif"],
        display: ['"IBM Plex Sans Condensed"', '"IBM Plex Sans"', "system-ui", "sans-serif"],
      },
      colors: {
        paper: "hsl(var(--paper))",
        surface: "hsl(var(--surface))",
        sunken: "hsl(var(--sunken))",
        ink: "hsl(var(--ink))",
        soft: "hsl(var(--soft))",
        faint: "hsl(var(--faint))",
        line: "hsl(var(--line))",
        accent: "hsl(var(--accent))",
        hold: "hsl(var(--hold))",
        review: "hsl(var(--review))",
        escalate: "hsl(var(--escalate))",
        good: "hsl(var(--good))",
      },
      borderRadius: { lg: "10px", md: "6px", sm: "3px" },
    },
  },
  plugins: [],
};
