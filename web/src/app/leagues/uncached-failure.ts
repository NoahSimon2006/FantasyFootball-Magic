// How a failed read leaves a "use cache" function without being cached, and without losing
// the API's error code on the way out.
//
// A failed read must not be cached (the next request should ask again), so the cached
// loaders throw it: Next.js stores nothing for a cached function that throws. But an error
// that crosses the cache boundary is re-created from the RSC stream, and in production that
// copy keeps only the error's `digest`: its message and any extra properties are stripped.
// The league pages need the code (LEAGUE_NOT_FOUND, SLEEPER_UNAVAILABLE, ...) to explain a
// failure, so the status and code travel in the digest, the one field Next.js passes
// through (it is also how notFound() and redirect() cross the same boundary).

import type { Outcome } from "@/lib/api/read-api";

/** The failure kind of `Outcome`: unreachable (no status), or an API error status and code. */
export type ReadFailure = Extract<Outcome<unknown>, { kind: "error" }>;

const DIGEST_PREFIX = "FM_UNCACHED_READ";

/** Thrown by a cached loader so the failure isn't stored. Carries the failure in `digest`. */
export class UncachedReadError extends Error {
  readonly digest: string;

  constructor(label: string, failure: ReadFailure) {
    super(`${label} failed (not cached)`);
    this.name = "UncachedReadError";
    this.digest = [
      DIGEST_PREFIX,
      failure.status ?? "",
      failure.code ?? "",
    ].join(";");
  }
}

/**
 * The failure an `UncachedReadError` carried, read back from its digest, or `undefined` for
 * anything else that was thrown. Callers rethrow those: a bug belongs in the route's
 * error.tsx, and Next.js's own control-flow errors must keep propagating.
 */
export function readFailureFrom(error: unknown): ReadFailure | undefined {
  const digest =
    typeof error === "object" && error !== null && "digest" in error
      ? error.digest
      : undefined;
  if (typeof digest !== "string") return undefined;

  const [prefix, status, code] = digest.split(";");
  if (prefix !== DIGEST_PREFIX) return undefined;

  const failure: ReadFailure = { kind: "error" };
  if (status !== undefined && /^\d{3}$/.test(status)) {
    failure.status = Number(status);
  }
  if (code) failure.code = code;
  return failure;
}
