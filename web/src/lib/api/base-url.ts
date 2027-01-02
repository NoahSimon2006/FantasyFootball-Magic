/** The local FastAPI server. 127.0.0.1, not "localhost", which hangs on this Windows setup. */
const DEFAULT_API_BASE_URL = "http://127.0.0.1:8000";

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]"]);

/**
 * Where the API runs, from the server-side `API_BASE_URL` env var. Plain http is accepted
 * only for this machine, where nothing crosses a network; anywhere else it throws, so a
 * deployment that would send requests unencrypted fails at startup instead of running.
 */
export function apiBaseUrl(): string {
  // `||`, not `??`, so an empty `API_BASE_URL=` line counts as unset.
  const url = new URL(process.env.API_BASE_URL || DEFAULT_API_BASE_URL);
  const allowed =
    url.protocol === "https:" ||
    (url.protocol === "http:" && LOOPBACK_HOSTS.has(url.hostname));
  if (!allowed) {
    throw new Error(
      `API_BASE_URL must start with https:// unless the API runs on this machine (host: ${url.host}).`,
    );
  }
  // No trailing slash, so joined paths never have "//api".
  return (url.origin + url.pathname).replace(/\/+$/, "");
}
