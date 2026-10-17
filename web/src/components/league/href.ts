// Links between the league pages. `owner` (a Sleeper user id) rides along on every link so
// each page can mark "your team"; it comes from the league list, never from storage.

function withOwner(path: string, owner: string | null | undefined): string {
  return owner ? `${path}?${new URLSearchParams({ owner })}` : path;
}

/** `/leagues?username=…`, or the bare picker. */
export function leaguesHref(username?: string | null): string {
  return username
    ? `/leagues?${new URLSearchParams({ username })}`
    : "/leagues";
}

/** `/leagues/<leagueId>`, plus `?owner=` when known. */
export function leagueHref(leagueId: string, owner?: string | null): string {
  return withOwner(`/leagues/${encodeURIComponent(leagueId)}`, owner);
}

/** `/leagues/<leagueId>/teams/<rosterId>`, plus `?owner=` when known. */
export function teamHref(
  leagueId: string,
  rosterId: number,
  owner?: string | null,
): string {
  return withOwner(
    `/leagues/${encodeURIComponent(leagueId)}/teams/${rosterId}`,
    owner,
  );
}
