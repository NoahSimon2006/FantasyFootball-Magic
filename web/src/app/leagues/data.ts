import { cacheLife } from "next/cache";

import {
  readFailureFrom,
  UncachedReadError,
} from "@/app/leagues/uncached-failure";
import type { UserLeagues } from "@/components/league/types";
import { api, type ApiClient } from "@/lib/api/client";
import { API_TIMEOUT_MS, readApi, type Outcome } from "@/lib/api/read-api";

const LABEL = "GET /api/v1/sleeper/users/{username}/leagues";

/**
 * A Sleeper user's leagues for the current season. Never throws; tests pass a fake client.
 * `username` must already match USERNAME_PATTERN (see ./query.ts).
 */
export function fetchUserLeagues(
  client: ApiClient,
  username: string,
): Promise<Outcome<UserLeagues>> {
  return readApi(LABEL, () =>
    client.GET("/api/v1/sleeper/users/{username}/leagues", {
      params: { path: { username } },
      signal: AbortSignal.timeout(API_TIMEOUT_MS),
    }),
  );
}

// Cached for 10 minutes, the same as the API's own cache of this Sleeper lookup: leagues
// rarely appear mid-session, and going back to the list from a league shouldn't wait on
// Sleeper again. The username is the cache key, so it sits in this server's memory for
// that long (the default "use cache" handler is in-memory only), just as it does in the
// API's cache; it is never written anywhere. Failures are thrown, so they're never cached
// (see ./uncached-failure.ts for how the error code survives the throw).
async function loadUserLeagues(
  username: string,
): Promise<Outcome<UserLeagues>> {
  "use cache";
  const result = await fetchUserLeagues(api, username);
  if (result.kind === "error") throw new UncachedReadError(LABEL, result);
  if (result.kind === "ok") {
    cacheLife({ stale: 600, revalidate: 600, expire: 1200 });
  } else {
    cacheLife("seconds"); // "No values yet" ends with the first data load; ask again soon.
  }
  return result;
}

/**
 * The /leagues page's entry point. Every API answer (or no answer) resolves to an outcome,
 * and a failure keeps its status and code; only a bug in the code itself throws.
 */
export async function getUserLeagues(
  username: string,
): Promise<Outcome<UserLeagues>> {
  try {
    return await loadUserLeagues(username);
  } catch (error) {
    // readApi has already logged the cause (never the username); the page shows the state.
    const failure = readFailureFrom(error);
    if (failure) return failure;
    throw error; // A bug or a Next.js control-flow error, not a failed read.
  }
}
