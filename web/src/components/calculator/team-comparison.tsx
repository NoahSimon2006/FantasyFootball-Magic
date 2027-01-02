import { useId } from "react";

import type { LineupImpactOut, Team } from "@/components/league/types";
import { YouTag } from "@/components/league/you-tag";
import { PANEL_CLASSES } from "@/components/ui/styles";
import { heatVar, type HeatStep } from "@/lib/charts/diverging";
import { ordinal } from "@/lib/ordinal";

type RankChange = LineupImpactOut["ranks"][number];
type RankGroup = RankChange["position"];

const ROWS: readonly { group: RankGroup; label: string }[] = [
  { group: "OVERALL", label: "Overall" },
  { group: "QB", label: "QB" },
  { group: "RB", label: "RB" },
  { group: "WR", label: "WR" },
  { group: "TE", label: "TE" },
  { group: "BENCH", label: "Bench" },
];

/** A team's rank before the trade and, once a trade is being previewed, after it. */
interface Standing {
  rank: number;
  tied: boolean;
  of: number;
  after: { rank: number; tied: boolean } | null;
}

/** First in the league is the top step, last is the bottom, the middle is neutral. */
export function rankStep(rank: number, of: number): HeatStep {
  if (of < 2) return 0;
  const middle = (of + 1) / 2;
  const step = Math.round((3 * (middle - rank)) / (middle - 1));
  return Math.max(-3, Math.min(3, step)) as HeatStep;
}

function standing(
  team: Team,
  teams: readonly Team[],
  group: RankGroup,
  impact: LineupImpactOut | null,
): Standing | null {
  const change = impact?.ranks.find((rank) => rank.position === group);
  if (change !== undefined) {
    return {
      rank: change.before,
      tied: change.before_tied,
      of: change.of,
      after: { rank: change.after, tied: change.after_tied },
    };
  }
  if (group === "OVERALL") {
    const sharing = teams.filter((t) => t.power_rank === team.power_rank);
    return {
      rank: team.power_rank,
      tied: sharing.length > 1,
      of: teams.length,
      after: null,
    };
  }
  const grade = team.grades.find((g) => g.position === group);
  return grade === undefined
    ? null
    : { rank: grade.rank, tied: grade.tied, of: grade.of, after: null };
}

/**
 * The two teams side by side: where each ranks in the league, overall and by position, and
 * where the trade being built would move them ("5th → 3rd"). The shade follows the rank
 * (blue near the top of the league, orange near the bottom) and the rank is always printed.
 */
export function TeamComparison({
  teams,
  a,
  b,
  yours,
  impactA = null,
  impactB = null,
}: {
  /** Everyone in the league, for the overall ranks. */
  teams: readonly Team[];
  a: Team;
  b: Team;
  /** Whether `a` is the visitor's own team; a shared link can show two other managers. */
  yours: boolean;
  impactA?: LineupImpactOut | null;
  impactB?: LineupImpactOut | null;
}) {
  const headingId = useId();
  const previewing = impactA !== null && impactB !== null;

  return (
    <section
      aria-labelledby={headingId}
      className={`${PANEL_CLASSES} p-4 sm:p-6`}
    >
      <h2 id={headingId} className="sr-only">
        How the teams compare
      </h2>
      <table className="mx-auto w-full max-w-2xl table-fixed text-center">
        <colgroup>
          <col />
          <col className="w-18 sm:w-28" />
          <col />
        </colgroup>
        <thead>
          <tr className="align-bottom">
            <th scope="col" className="pb-3 font-semibold text-ink">
              <span className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1">
                <span className="min-w-0 wrap-anywhere">{a.manager}</span>
                {yours ? <YouTag /> : null}
              </span>
            </th>
            <td />
            <th
              scope="col"
              className="pb-3 font-semibold wrap-anywhere text-ink"
            >
              {b.manager}
            </th>
          </tr>
        </thead>
        <tbody>
          {ROWS.map(({ group, label }) => (
            <tr key={group}>
              <RankCell standing={standing(a, teams, group, impactA)} />
              <th scope="row" className="text-sm font-medium text-ink-muted">
                {label}
              </th>
              <RankCell standing={standing(b, teams, group, impactB)} />
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-3 text-center text-sm text-pretty text-ink-muted">
        {previewing
          ? `Ranks out of ${teams.length} teams. An arrow shows where this trade moves a team.`
          : `Ranks out of ${teams.length} teams, by projected points for the rest of the season. Bench is by trade value.`}
      </p>
    </section>
  );
}

function RankCell({ standing }: { standing: Standing | null }) {
  if (standing === null) {
    return <td className="py-1 text-sm text-ink-muted">Not ranked</td>;
  }
  const { rank, tied, of, after } = standing;
  const before = ordinal(rank, tied);
  const moved = after !== null ? ordinal(after.rank, after.tied) : before;
  return (
    <td className="py-1">
      <span
        className="block rounded-md px-1 py-1.5 text-sm font-semibold text-ink transition-colors duration-200"
        style={{ backgroundColor: heatVar(rankStep(after?.rank ?? rank, of)) }}
      >
        {moved === before ? (
          before
        ) : (
          <>
            <span className="font-normal">{before}</span>
            <span aria-hidden="true"> → </span>
            <span className="sr-only"> before the trade, </span>
            {moved}
            <span className="sr-only"> after it</span>
          </>
        )}
      </span>
    </td>
  );
}
