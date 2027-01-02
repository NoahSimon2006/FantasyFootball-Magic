// Links that open the calculator with a trade already in it:
//   /calculator?league=<id>&a=<roster>&b=<roster>&give=<ids>&get=<ids>   between two rosters
//   /calculator?teams=12&ppr=1&superflex=false&give=<ids>&get=<ids>      players and format only
// `give` is what team A gives (team B receives it), `get` what team A receives. Ids are
// comma-separated so a link stays short and readable.
import { formatToQuery, type LeagueFormatParams } from "@/lib/league-format";

/** At most this many players per side, the API's limit (LeagueTradeRequest). */
export const MAX_TRADE_PLAYERS = 10;

export interface TradeQuery {
  league?: string;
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

/** Sleeper's league ids are long numbers; anything else is ignored. */
function leagueId(value: SearchParamValue): string | undefined {
  const raw = first(value)?.trim() ?? "";
  return /^\d{1,25}$/.test(raw) ? raw : undefined;
}

/** The trade in a link, read tolerantly (it's user input). */
export function parseTradeQuery(
  search: Record<string, SearchParamValue>,
): TradeQuery {
  return {
    league: leagueId(search.league),
    a: rosterId(search.a),
    b: rosterId(search.b),
    give: playerIds(search.give),
    get: playerIds(search.get),
  };
}

// Commas left unescaped: ids never contain one, and the link stays legible.
const idList = (ids: readonly string[]) =>
  ids.map(encodeURIComponent).join(",");

/** The calculator, synced to `league`, with these rosters and players filled in. */
export function leagueTradeHref(
  league: string,
  { a, b, give = [], get = [] }: Partial<Omit<TradeQuery, "league">>,
): string {
  const params = [`league=${encodeURIComponent(league)}`];
  if (a !== undefined) params.push(`a=${a}`);
  if (b !== undefined) params.push(`b=${b}`);
  if (give.length > 0) params.push(`give=${idList(give)}`);
  if (get.length > 0) params.push(`get=${idList(get)}`);
  return `/calculator?${params.join("&")}`;
}

/** A link anyone can open: the players and the format, never whose league it is. */
export function sharedTradeHref(
  format: LeagueFormatParams,
  give: readonly string[],
  get: readonly string[],
): string {
  const params = Object.entries(formatToQuery(format)).map(
    ([key, value]) => `${key}=${String(value)}`,
  );
  return `/calculator?${[...params, `give=${idList(give)}`, `get=${idList(get)}`].join("&")}`;
}
