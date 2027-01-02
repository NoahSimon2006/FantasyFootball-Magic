// Regenerating API types: after any API change, run `uv run python -m app.export_openapi` in
// api/, then `npm run gen:api` in web/. Never hand-edit openapi.json or schema.d.ts; tests
// on both sides (api/tests/test_openapi_contract.py, schema.test.ts) fail while they're stale.
import createClient, { type Client, type ClientOptions } from "openapi-fetch";

import { apiBaseUrl } from "./base-url";
import type { paths } from "./schema";

/** A client whose paths, parameters, and responses are all typed from the API's schema. */
export type ApiClient = Client<paths>;

export interface ApiClientOptions {
  /** Defaults to the server-side `API_BASE_URL` env var, then http://127.0.0.1:8000. */
  baseUrl?: string;
  /** Defaults to the global fetch. Tests pass a fake. */
  fetch?: ClientOptions["fetch"];
}

export function createApiClient({
  baseUrl = apiBaseUrl(),
  // Look the global fetch up on each request rather than letting openapi-fetch capture it
  // once: Next.js swaps in its own instrumented fetch on the server, and a reference taken
  // before that swap would silently bypass it.
  fetch = (request: Request) => globalThis.fetch(request),
}: ApiClientOptions = {}): ApiClient {
  return createClient<paths>({ baseUrl, fetch });
}

/** The app's client, for server code: `API_BASE_URL` is not exposed to the browser. */
export const api = createApiClient();

/**
 * The client for browser code (Client Components). An empty base URL makes every request
 * same-origin (`/api/v1/...` on the web server), which next.config.ts rewrites to the API:
 * no CORS to configure, and the browser never needs to know where the API runs.
 */
export const browserApi = createApiClient({ baseUrl: "" });
