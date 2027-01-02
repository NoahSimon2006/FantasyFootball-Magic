import type { NextConfig } from "next";

import { apiBaseUrl } from "./src/lib/api/base-url";

const API_BASE_URL = apiBaseUrl();

// Sent with every page. There is no script-src: Next.js puts inline scripts in its pages, and
// allowing those safely needs a fresh nonce per request, which rules out prerendered pages.
const SECURITY_HEADERS = [
  // Use https for the next year. Browsers ignore this on plain http, so localhost still works.
  { key: "Strict-Transport-Security", value: "max-age=31536000" },
  {
    key: "Content-Security-Policy",
    value: "frame-ancestors 'none'; object-src 'none'; base-uri 'self'",
  },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    return [{ source: "/:path*", headers: SECURITY_HEADERS }];
  },
  // The league trade page became part of the calculator. Old links keep their players: Next
  // passes the rest of the query along.
  async redirects() {
    return [
      {
        source: "/leagues/:leagueId/trade",
        destination: "/calculator?league=:leagueId",
        permanent: false,
      },
    ];
  },
  // Browser code calls the API at the web app's own origin (`browserApi` in
  // src/lib/api/client.ts) and Next.js proxies those requests to FastAPI. Read when the
  // server starts (`next dev`) or at build time (`next build`).
  async rewrites() {
    return [
      {
        source: "/api/v1/:path*",
        destination: `${API_BASE_URL}/api/v1/:path*`,
      },
    ];
  },
};

export default nextConfig;
