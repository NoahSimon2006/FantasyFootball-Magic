import { formatPoints } from "@/components/rankings/format";
import { linearScale } from "@/lib/charts/scale";
import { ordinal } from "@/lib/ordinal";

import { PositionSquare } from "./position-square";
import type { Grade, GradePosition, Team } from "./types";

/** The starting groups drawn as strips. BENCH is trade value, not pts/wk, so it isn't one. */
export const STRIP_POSITIONS = [
  "QB",
  "RB",
  "WR",
  "TE",
] as const satisfies readonly GradePosition[];

/** "2nd of 12", "T-3rd of 12". */
export function rankLabel(grade: Pick<Grade, "rank" | "tied" | "of">): string {
  return `${ordinal(grade.rank, grade.tied)} of ${grade.of}`;
}

export interface StripDot {
  rosterId: number;
  manager: string;
  score: number;
  /** Horizontal position as a percent of the strip's width, 0 to 100. */
  x: number;
}

export interface StripRow {
  position: GradePosition;
  /** This team's grade for the group: rank, score and the league median. */
  grade: Grade;
  team: StripDot;
  /** Every other team that has a grade for the group, in league order. */
  others: StripDot[];
  medianX: number;
  min: number;
  max: number;
}

function gradeFor(team: Team, position: GradePosition): Grade | undefined {
  return team.grades.find((grade) => grade.position === position);
}

/**
 * One strip: every team's score for `position` placed on a scale that runs from the league's
 * lowest score (0%) to its highest (100%). Each row gets its own scale because the groups
 * spread very differently (QBs sit a few points apart, WRs tens), and the end labels say so.
 * Percent positions let the SVG stretch to any width while its dots keep their pixel size.
 * `undefined` when this team has no grade for the group.
 */
export function stripRow(
  teams: readonly Team[],
  rosterId: number,
  position: GradePosition,
): StripRow | undefined {
  const team = teams.find((candidate) => candidate.roster_id === rosterId);
  const grade = team && gradeFor(team, position);
  if (!team || !grade) return undefined;

  const graded = teams.flatMap((candidate) => {
    const candidateGrade = gradeFor(candidate, position);
    return candidateGrade
      ? [{ team: candidate, score: candidateGrade.score }]
      : [];
  });
  const scores = graded.map(({ score }) => score);
  const min = Math.min(...scores);
  const max = Math.max(...scores);
  const x = linearScale([min, max], [0, 100], { clamp: true });
  const dot = (candidate: Team, score: number): StripDot => ({
    rosterId: candidate.roster_id,
    manager: candidate.manager,
    score,
    x: x(score),
  });

  return {
    position,
    grade,
    team: dot(team, grade.score),
    others: graded
      .filter(({ team: candidate }) => candidate.roster_id !== rosterId)
      .map(({ team: candidate, score }) => dot(candidate, score)),
    medianX: x(grade.league_median),
    min,
    max,
  };
}

/** An SVG length in percent, trimmed: 50 → "50%", 33.3333 → "33.33%". */
function percent(x: number): string {
  return `${Math.round(x * 100) / 100}%`;
}

// Strip geometry in px. The dots sit on the baseline; this team's value floats above its dot
// and the scale's end values sit below the line, so the two never collide.
const HEIGHT = 50;
const BASELINE_Y = 26;
const VALUE_Y = 13;
const EXTENT_Y = 47;
const TICK_HALF = 9;

/** Keeps the value label inside the strip when the dot is near an end. */
function labelAnchor(x: number): "start" | "middle" | "end" {
  if (x < 8) return "start";
  if (x > 92) return "end";
  return "middle";
}

function Strip({ row }: { row: StripRow }) {
  const { position, grade, team, others, medianX, min, max } = row;
  const median = formatPoints(grade.league_median);
  const label = `${position}: ${team.manager} ${formatPoints(team.score)} pts/wk over replacement, ${rankLabel(grade)}. League median ${median}; league range ${formatPoints(min)} to ${formatPoints(max)}.`;

  return (
    // The padding leaves room for the end dots' radius; the SVG itself doesn't clip.
    <div className="px-1.5">
      <svg
        width="100%"
        height={HEIGHT}
        overflow="visible"
        role="img"
        aria-label={label}
        className="block"
      >
        <line
          x1="0%"
          x2="100%"
          y1={BASELINE_Y}
          y2={BASELINE_Y}
          strokeWidth={1}
          className="stroke-rule-strong"
        />
        {others.map((dot) => (
          <circle
            key={dot.rosterId}
            data-testid="team-dot"
            cx={percent(dot.x)}
            cy={BASELINE_Y}
            r={3}
            className="fill-ink-faint"
          >
            <title>{`${dot.manager}: ${formatPoints(dot.score)}`}</title>
          </circle>
        ))}
        <line
          data-testid="median-tick"
          x1={percent(medianX)}
          x2={percent(medianX)}
          y1={BASELINE_Y - TICK_HALF}
          y2={BASELINE_Y + TICK_HALF}
          strokeWidth={2}
          className="stroke-signal"
        >
          <title>{`League median: ${median}`}</title>
        </line>
        <circle
          data-testid="this-team-dot"
          cx={percent(team.x)}
          cy={BASELINE_Y}
          r={5}
          className="fill-ink"
        >
          <title>{`${team.manager}: ${formatPoints(team.score)}`}</title>
        </circle>
        <text
          x={percent(team.x)}
          y={VALUE_Y}
          textAnchor={labelAnchor(team.x)}
          className="fill-ink font-mono text-xs font-medium"
        >
          {formatPoints(team.score)}
        </text>
        <text
          x="0%"
          y={EXTENT_Y}
          textAnchor="start"
          className="fill-ink-faint font-mono text-[0.6875rem]"
        >
          {formatPoints(min)}
        </text>
        <text
          x="100%"
          y={EXTENT_Y}
          textAnchor="end"
          className="fill-ink-faint font-mono text-[0.6875rem]"
        >
          {formatPoints(max)}
        </text>
      </svg>
    </div>
  );
}

/**
 * Where this team stands in each starting group, against every team in the league: small
 * multiples, one dot plot per position. Everything the dots show is also printed as text
 * (the rank beside each row, this team's value above its dot), so nothing depends on hover.
 */
export function PositionStrip({
  teams,
  rosterId,
}: {
  teams: readonly Team[];
  rosterId: number;
}) {
  const rows = STRIP_POSITIONS.flatMap((position) => {
    const row = stripRow(teams, rosterId, position);
    return row ? [{ position, row }] : [];
  });
  const team = teams.find((candidate) => candidate.roster_id === rosterId);
  const bench = team && gradeFor(team, "BENCH");
  const otherCount = Math.max(0, teams.length - 1);

  return (
    <section aria-labelledby="position-strip-heading" className="py-6">
      <h2
        id="position-strip-heading"
        className="font-display text-xl font-bold text-ink"
      >
        Position groups
      </h2>
      <p className="mt-1 max-w-prose text-sm text-pretty text-ink-muted">
        Starting points per week over a replacement-level player. The large dark
        dot is this team, the small dots are the other {otherCount} teams, and
        the yellow tick is the league median. Each row has its own scale, from
        the league&rsquo;s lowest score to its highest.
      </p>

      {rows.length > 0 ? (
        <ul className="mt-4 border-b border-rule">
          {rows.map(({ position, row }) => (
            <li
              key={position}
              className="grid gap-x-6 border-t border-rule py-2 sm:grid-cols-[7rem_1fr] sm:items-center"
            >
              <p className="flex items-baseline gap-2 text-sm sm:flex-col sm:gap-0.5">
                <span className="flex items-center gap-1.5 font-semibold text-ink">
                  <PositionSquare position={position} />
                  {position}
                </span>
                <span className="font-mono font-medium text-ink">
                  {rankLabel(row.grade)}
                </span>
              </p>
              <Strip row={row} />
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-4 border-y border-rule py-3 text-sm text-ink-muted">
          No position grades for this team yet.
        </p>
      )}

      {bench ? (
        <p className="mt-3 text-sm text-pretty text-ink-muted">
          <span className="font-semibold text-ink">Bench</span>{" "}
          <span className="font-mono font-medium text-ink">
            {formatPoints(bench.score)}
          </span>{" "}
          trade value,{" "}
          <span className="font-mono font-medium text-ink">
            {rankLabel(bench)}
          </span>{" "}
          (league median{" "}
          <span className="font-mono">{formatPoints(bench.league_median)}</span>
          ). That&rsquo;s the trade value of the players outside this
          week&rsquo;s best lineup, so it isn&rsquo;t on the points scale above.
        </p>
      ) : null}
    </section>
  );
}
