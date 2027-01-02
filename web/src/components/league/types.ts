// Names for the generated API types the league pages use. These are aliases, not copies:
// the shapes come from schema.d.ts, so a backend change shows up here as a type error.
import type { components } from "@/lib/api/schema";

type Schemas = components["schemas"];

/** GET /sleeper/leagues/{league_id}/analysis */
export type LeagueAnalysis = Schemas["LeagueAnalysisResponse"];
/** GET /sleeper/users/{username}/leagues */
export type UserLeagues = Schemas["UserLeaguesResponse"];

export type LeagueSummary = Schemas["LeagueSummaryOut"];
export type LeagueFormat = Schemas["LeagueFormatOut"];
export type Team = Schemas["TeamOut"];
/** A team's rank within its league for one position group. `z` is for shading only. */
export type Grade = Schemas["GradeOut"];
export type RosterPlayer = Schemas["RosterPlayerOut"];
export type PlayerValue = Schemas["PlayerValueOut"];
/** What a trade does to one team's lineup and league ranks. */
export type LineupImpactOut = Schemas["LineupImpactOut"];
export type Notice = Schemas["NoticeOut"];
/** The API's single error body, `{"error": {"code", "message"}}`. */
export type ApiErrorBody = Schemas["ErrorResponse"];

export type GradePosition = Grade["position"];
export type NoticeCode = Notice["code"];
export type LeagueKind = LeagueSummary["kind"];
export type RosterRole = RosterPlayer["role"];

/** Heatmap column order; `satisfies` rejects anything the API wouldn't send. */
export const GRADE_POSITIONS = [
  "QB",
  "RB",
  "WR",
  "TE",
  "BENCH",
] as const satisfies readonly GradePosition[];

/**
 * The API's error codes, from the table in .claude/rules/api-conventions.md. The OpenAPI
 * schema types `code` as a plain string, so this list is the one hand-kept piece here;
 * keep it in step with that table. (The API can also answer NOT_FOUND / HTTP_<status> for
 * unknown routes and LEAGUE_ANALYSIS_FAILED as a fallback; pages treat those as generic.)
 */
export const API_ERROR_CODES = [
  "VALIDATION_ERROR",
  "PLAYER_NOT_FOUND",
  "SLEEPER_USER_NOT_FOUND",
  "SLEEPER_UNAVAILABLE",
  "VALUES_UNAVAILABLE",
  "LEAGUE_NOT_FOUND",
  "LEAGUE_NOT_SUPPORTED",
  "LEAGUE_SEASON_NOT_CURRENT",
  "LEAGUE_NOT_DRAFTED",
] as const;

export type ApiErrorCode = (typeof API_ERROR_CODES)[number];

/** Narrows `Outcome`'s `code?: string` (from readApi) to a known code for a switch. */
export function isApiErrorCode(code: string | undefined): code is ApiErrorCode {
  return (API_ERROR_CODES as readonly string[]).includes(code ?? "");
}
