import { cacheLife } from "next/cache";

import type { ValuesResponse } from "@/components/rankings/types";
import { api, type ApiClient } from "@/lib/api/client";
import { API_TIMEOUT_MS, readApi, type Outcome } from "@/lib/api/read-api";

export type TopValuesResult = Outcome<ValuesResponse>;

/** How many players the home page shows. */
export const TOP_VALUES_LIMIT = 10;

/** The top players from GET /api/v1/values in the default format. Never throws; tests pass a fake client. */
export function fetchTopValues(client: ApiClient): Promise<TopValuesResult> {
  return readApi("GET /api/v1/values", () =>
    client.GET("/api/v1/values", {
      params: { query: { limit: TOP_VALUES_LIMIT } },
      signal: AbortSignal.timeout(API_TIMEOUT_MS),
    }),
  );
}

// Cached the same way as /rankings (see app/rankings/data.ts): values change at most once a
// day, so a good answer is kept for 5 minutes and "no projections yet" for seconds. A failure
// is thrown so Next.js stores nothing and the next visit asks the API again.
async function loadTopValues(): Promise<TopValuesResult> {
  "use cache";
  const result = await fetchTopValues(api);
  if (result.kind === "error") {
    throw new Error("GET /api/v1/values failed (not cached)");
  }
  if (result.kind === "ok") {
    cacheLife({ stale: 300, revalidate: 300, expire: 3600 });
  } else {
    cacheLife("seconds");
  }
  return result;
}

/** The home page's single entry point: always resolves to one of the three outcomes. */
export async function getTopValues(): Promise<TopValuesResult> {
  try {
    return await loadTopValues();
  } catch {
    // readApi has already logged the cause; the table shows its error state.
    return { kind: "error" };
  }
}
