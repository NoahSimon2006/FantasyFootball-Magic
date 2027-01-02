// Shared by every page that reads the API on the server (/rankings, /trending, the league pages).

/**
 * What a page can show for one API read. Each kind is a designed state, so a view switches
 * on `kind` instead of catching exceptions.
 */
export type Outcome<T> =
  | { kind: "ok"; data: T }
  /** 503 VALUES_UNAVAILABLE: no projections loaded yet, the normal state before the first data load. */
  | { kind: "unavailable" }
  /**
   * The API was unreachable, timed out, or answered with something unusable. `status` and
   * `code` (the API's error code, e.g. LEAGUE_NOT_FOUND) are set when it did answer, so a
   * page can explain a known failure instead of showing a generic one.
   */
  | { kind: "error"; status?: number; code?: string };

/** How long a read may take before the page shows its error state instead of loading forever. */
export const API_TIMEOUT_MS = 10_000;

/** The parts of an openapi-fetch result this module looks at. */
interface ApiResult<T> {
  data?: T;
  error?: unknown;
  response: Response;
}

/**
 * The `code` from the API's single error shape, `{"error": {"code", "message"}}`. The
 * generated schema only describes 422 bodies, so other statuses are checked at runtime.
 */
export function apiErrorCode(body: unknown): string | undefined {
  if (typeof body !== "object" || body === null || !("error" in body)) {
    return undefined;
  }
  const { error } = body;
  if (typeof error !== "object" || error === null || !("code" in error)) {
    return undefined;
  }
  return typeof error.code === "string" ? error.code : undefined;
}

/**
 * Runs one API call and classifies the answer. Never throws: a refused connection, a
 * timeout, or a body that isn't JSON all become `{ kind: "error" }`, logged with `label`.
 */
export async function readApi<T>(
  label: string,
  call: () => Promise<ApiResult<T>>,
): Promise<Outcome<T>> {
  let result: ApiResult<T>;
  try {
    result = await call();
  } catch (cause) {
    // The caller cancelled it (a newer request, or the page went away): nothing went wrong.
    if (cause instanceof Error && cause.name === "AbortError") {
      return { kind: "error" };
    }
    console.error(`${label}: the API could not be reached`, cause);
    return { kind: "error" };
  }

  const { data, error, response } = result;
  if (response.ok && data !== undefined) return { kind: "ok", data };

  const code = apiErrorCode(error);
  if (response.status === 503 && code === "VALUES_UNAVAILABLE") {
    return { kind: "unavailable" };
  }
  console.error(
    `${label}: the API answered ${response.status}${code ? ` ${code}` : ""}`,
  );
  return { kind: "error", status: response.status, code };
}
