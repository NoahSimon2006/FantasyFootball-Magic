import localFont from "next/font/local";

/**
 * Figtree, the one typeface: a single variable file with every weight from 300 to 900, and
 * tabular figures so columns of numbers line up. It is served from a committed woff2 (latin
 * subset, SIL OFL; the license sits beside it) rather than `next/font/google`, so builds work
 * offline and no request ever leaves for a font CDN. globals.css wires the variable into
 * Tailwind's `font-sans`.
 */
const figtree = localFont({
  src: "./fonts/figtree-latin-wght-normal.woff2",
  weight: "300 900",
  variable: "--font-figtree",
  display: "swap",
});

/** The class name that defines the font variable; put it on <html>. */
export const fontVariables = figtree.variable;
