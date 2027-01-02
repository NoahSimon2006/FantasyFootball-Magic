// The trade builder's URL: `/leagues/<id>/trade?a=<roster>&b=<roster>&give=<ids>&get=<ids>`.
// `give` is what team A gives (team B receives it), `get` what team A receives. Ids are
// comma-separated so a link stays short and readable.

/** At most this many players per side, the API's limit (LeagueTradeRequest). */
export const MAX_TRADE_PLAYERS = 10;

export interface TradeQuery {
  a?: number;
  b?: number;
  give: string[];
  get: string[];
}

type SearchParamValue = string | string[] | undefined;

function first(value: SearchParamValue): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function rosterId(value: SearchParamValue): number | undefined {
  const raw = first(value)?.trim() ?? "";
  return /^\d{1,9}$/.test(raw) ? Number(raw) : undefined;
}

/** Player ids: Sleeper's are digits, team defenses are letters ("KC"). Anything else is dropped. */
function playerIds(value: SearchParamValue): string[] {
  const ids = (first(value) ?? "")
    .split(",")
    .map((id) => id.trim())
    .filter((id) => /^[A-Za-z0-9]{1,20}$/.test(id));
  return [...new Set(ids)].slice(0, MAX_TRADE_PLAYERS);
}

/** The builder's query string, read tolerantly (it's user input). */
export function parseTradeQuery(
  search: Record<string, SearchParamValue>,
): TradeQuery {
  return {
    a: rosterId(search.a),
    b: rosterId(search.b),
    give: playerIds(search.give),
    get: playerIds(search.get),
  };
}

export function tradeBuilderHref(
  leagueId: string,
  { a, b, give = [], get = [] }: Partial<TradeQuery>,
): string {
  const params: string[] = [];
  if (a !== undefined) params.push(`a=${a}`);
  if (b !== undefined) params.push(`b=${b}`);
  // Commas left unescaped: ids never contain one, and the link stays legible.
  const ids = (list: string[]) => list.map(encodeURIComponent).join(",");
  if (give.length > 0) params.push(`give=${ids(give)}`);
  if (get.length > 0) params.push(`get=${ids(get)}`);
  const path = `/leagues/${encodeURIComponent(leagueId)}/trade`;
  return params.length > 0 ? `${path}?${params.join("&")}` : path;
}
