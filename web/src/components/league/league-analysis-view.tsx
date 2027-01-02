import { PageHeader } from "@/components/ui/page-header";
import type { Outcome } from "@/lib/api/read-api";

import { CompositionBars } from "./composition-bars";
import { GradeHeatmap } from "./grade-heatmap";
import { leagueHref } from "./href";
import { LeagueHeader } from "./league-header";
import { analysisProblem, LeagueProblem } from "./league-problem";
import { Notices } from "./notices";
import { PowerChart } from "./power-chart";
import { PANEL_CLASSES, SECTION_TITLE_CLASSES } from "@/components/ui/styles";
import type { LeagueAnalysis } from "./types";

/**
 * The /leagues/<id> page body: the league header, its notes, the power chart, then the
 * position-group heatmap. A failure keeps a plain page heading over the matching problem.
 * `owner` (from the league list's link) picks out the visitor's team, if it's in here.
 */
export function LeagueAnalysisView({
  result,
  leagueId,
  owner,
}: {
  result: Outcome<LeagueAnalysis>;
  leagueId: string;
  owner: string | null;
}) {
  if (result.kind !== "ok") {
    return (
      <>
        <PageHeader title="League analysis" />
        <LeagueProblem
          problem={analysisProblem(result)}
          retryHref={leagueHref(leagueId, owner)}
        />
      </>
    );
  }

  const analysis = result.data;
  const { teams } = analysis;
  const ownerTeam = owner
    ? teams.find((team) => team.owner_id === owner)
    : undefined;
  const ownerRosterId = ownerTeam?.roster_id ?? null;

  return (
    <>
      <LeagueHeader analysis={analysis} ownerTeam={ownerTeam} owner={owner} />
      <Notices notices={analysis.notices} />
      {teams.length === 0 ? (
        <section
          aria-labelledby="league-empty-title"
          className={`${PANEL_CLASSES} mt-8 px-5 py-8 sm:px-8`}
        >
          <h2 id="league-empty-title" className={SECTION_TITLE_CLASSES}>
            No teams to rank
          </h2>
          <p className="mt-2 max-w-prose text-pretty text-ink-muted">
            Sleeper sent this league without any rosters, so there is nothing to
            compare yet.
          </p>
        </section>
      ) : (
        <>
          <section aria-labelledby="power-title" className="mt-10">
            <h2 id="power-title" className={SECTION_TITLE_CLASSES}>
              Power rankings
            </h2>
            <p className="mt-1 max-w-prose text-sm text-pretty text-ink-muted">
              Teams ranked by the points their best lineup is projected to score
              each week for the rest of the season.
            </p>
            <div className="mt-4">
              <PowerChart
                teams={teams}
                leagueId={leagueId}
                ownerRosterId={ownerRosterId}
                owner={owner}
              />
            </div>
          </section>
          <section aria-labelledby="groups-title" className="mt-12">
            <h2 id="groups-title" className={SECTION_TITLE_CLASSES}>
              Position groups
            </h2>
            <p className="mt-1 max-w-prose text-sm text-pretty text-ink-muted">
              Where each team’s starters rank at every position, and how deep
              its bench is. Open a team for its roster.
            </p>
            <div className="mt-4">
              <GradeHeatmap
                teams={teams}
                leagueId={leagueId}
                ownerRosterId={ownerRosterId}
                owner={owner}
              />
            </div>
          </section>
          <section aria-labelledby="composition-title" className="mt-12 pb-12">
            <h2 id="composition-title" className={SECTION_TITLE_CLASSES}>
              Where each team’s trade value sits
            </h2>
            <p className="mt-1 max-w-prose text-sm text-pretty text-ink-muted">
              Each bar splits a roster’s total player value by position: QB, RB,
              WR and TE, left to right.
            </p>
            <div className="mt-4">
              <CompositionBars
                teams={teams}
                leagueId={leagueId}
                owner={owner}
              />
            </div>
          </section>
        </>
      )}
    </>
  );
}
