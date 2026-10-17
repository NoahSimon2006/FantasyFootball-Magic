import localFont from "next/font/local";

/**
 * The three typefaces, served from committed woff2 files (latin subset, SIL OFL; licenses sit
 * beside the files). `next/font/local` rather than `next/font/google` so builds work offline
 * and no request ever leaves for a font CDN. Each exposes a CSS variable that globals.css
 * wires into Tailwind's `font-display`, `font-sans` and `font-mono`.
 *
 * Roles: Bricolage Grotesque for page titles and the wordmark only, Instrument Sans for UI
 * text, JetBrains Mono for every number (values, ranks, deltas).
 */
const bricolage = localFont({
  src: [
    {
      path: "./fonts/bricolage-grotesque-latin-700-normal.woff2",
      weight: "700",
      style: "normal",
    },
  ],
  variable: "--font-bricolage",
  display: "swap",
});

const instrumentSans = localFont({
  src: [
    {
      path: "./fonts/instrument-sans-latin-400-normal.woff2",
      weight: "400",
      style: "normal",
    },
    {
      path: "./fonts/instrument-sans-latin-600-normal.woff2",
      weight: "600",
      style: "normal",
    },
  ],
  variable: "--font-instrument-sans",
  display: "swap",
});

const jetbrainsMono = localFont({
  src: [
    {
      path: "./fonts/jetbrains-mono-latin-500-normal.woff2",
      weight: "500",
      style: "normal",
    },
  ],
  variable: "--font-jetbrains-mono",
  display: "swap",
});

/** Space-separated class names that define the three font variables; put them on <html>. */
export const fontVariables = [
  bricolage.variable,
  instrumentSans.variable,
  jetbrainsMono.variable,
].join(" ");
