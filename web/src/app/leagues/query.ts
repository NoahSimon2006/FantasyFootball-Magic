// URL params of the league pages. URLs are user input, so parsing is tolerant: anything
// unusable reads as "not given" (or, for a username, as a username we won't send to the API).

type SearchParamValue = string | string[] | undefined;

/** The API's own rule for a Sleeper username (letters, digits, underscores; up to 40). */
export const USERNAME_PATTERN = /^[A-Za-z0-9_]{1,40}$/;

/** The same rule as an HTML `pattern` attribute, so browsers check it before submitting. */
export const USERNAME_INPUT_PATTERN = "[A-Za-z0-9_]{1,40}";

/** A Sleeper user id or league id: digits only, the API's pattern for league ids. */
const SLEEPER_ID_PATTERN = /^\d{1,20}$/;

/** What `?username=` asked for. */
export type UsernameQuery =
  | { kind: "none" }
  /** Typed, but not something Sleeper could have as a username; shown back with a hint. */
  | { kind: "invalid"; username: string }
  | { kind: "valid"; username: string };

function firstValue(value: SearchParamValue): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/** `?username=` trimmed. Blank means none; anything off-pattern is `invalid`, never sent on. */
export function parseUsername(raw: SearchParamValue): UsernameQuery {
  const username = firstValue(raw)?.trim() ?? "";
  if (username === "") return { kind: "none" };
  return USERNAME_PATTERN.test(username)
    ? { kind: "valid", username }
    : { kind: "invalid", username };
}

/**
 * `?owner=`: the Sleeper user id the league list put on each league link, so the league
 * and team pages can mark "your team". Anything that isn't an id is ignored.
 */
export function parseOwner(raw: SearchParamValue): string | null {
  const owner = firstValue(raw)?.trim() ?? "";
  return SLEEPER_ID_PATTERN.test(owner) ? owner : null;
}
