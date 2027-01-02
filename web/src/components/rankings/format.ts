// Number and date formatting shared by /rankings and /trending (see href.ts for why it
// lives in this folder). Fixed to en-US so server output never varies by machine locale.

import type { components } from "@/lib/api/schema";

type SeasonForm = components["schemas"]["SeasonFormOut"];

const POINTS = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

const SIGNED_POINTS = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
  signDisplay: "exceptZero",
});

const SIGNED_COUNT = new Intl.NumberFormat("en-US", {
  maximumFractionDigits: 0,
  signDisplay: "exceptZero",
});

const COUNT = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });

// The API sends calendar dates ("2026-10-14"). Formatting them in UTC keeps the day the API
// meant; a local time zone west of UTC would show the day before.
const CALENDAR_DATE = new Intl.DateTimeFormat("en-US", {
  dateStyle: "medium",
  timeZone: "UTC",
});

/** A typographic minus lines up with "+" and is read as "minus" by screen readers. */
function withMinusSign(text: string): string {
  return text.replace("-", "−");
}

/** Fantasy points with one decimal: "182.4", "1,204.0". */
export function formatPoints(points: number): string {
  return withMinusSign(POINTS.format(points));
}

/**
 * True for a player the model has no projection for (injured, or a kicker or defense). The
 * API sends him value 0 with no rank, while a projected player worth 0 does have a rank, so
 * showing both as "0.0" would call an unknown player worthless.
 */
export function hasNoProjection(player: {
  value: number;
  overall_rank: number | null;
}): boolean {
  return player.value === 0 && player.overall_rank === null;
}

/** What a player has really scored: "17.3 a game in 2026 (14 games)". */
export function describeForm(form: SeasonForm | null): string {
  if (form === null) return "No games this season or last";
  const games = form.games === 1 ? "1 game" : `${form.games} games`;
  return `${formatPoints(form.points_per_game)} a game in ${form.season} (${games})`;
}

/** The weeks values cover: "weeks 7–17", or "week 17" when one is left. */
export function formatWeeks(from: number, through: number): string {
  return from === through ? `week ${from}` : `weeks ${from}–${through}`;
}

/** What to show in place of the numbers for a player with no projection. */
export const NO_PROJECTION = "No projection";

/** A change in points with its sign spelled out: "+6.2", "−3.0", "0.0". */
export function formatSignedPoints(change: number): string {
  return withMinusSign(SIGNED_POINTS.format(change));
}

/** A whole count: "1,024". */
export function formatCount(count: number): string {
  return COUNT.format(count);
}

/** A change in a count with its sign spelled out: "+4", "−2", "0". */
export function formatSignedCount(change: number): string {
  return withMinusSign(SIGNED_COUNT.format(change));
}

/** "2026-10-14" becomes "Oct 14, 2026"; anything unparseable is shown as given. */
export function formatDate(isoDate: string): string {
  const date = new Date(`${isoDate}T00:00:00Z`);
  return Number.isNaN(date.getTime()) ? isoDate : CALENDAR_DATE.format(date);
}
