import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { getLeagueAnalysis } from "@/app/leagues/[leagueId]/data";
import { NeedsSurplus } from "@/components/league/needs-surplus";
import { PositionStrip } from "@/components/league/position-strip";
import { RosterTable } from "@/components/league/roster-table";
import { TEXT_LINK_CLASSES, TeamHeader } from "@/components/league/team-header";
import { TeamSkeleton } from "@/components/league/team-skeleton";

import { parseRosterId, teamPageView, type TeamProblem } from "./team";
import {
  TargetsSection,
  TargetsSkeleton,
  WaiversSection,
  WaiversSkeleton,
} from "./team-sections";

export const metadata: Metadata = {
  title: "Team analysis",
  description:
    "One team in a Sleeper league: its position groups against the league, its roster with each player's lineup role and cost, and where it is thin or has players to spare.",
};

type TeamPageProps = PageProps<"/leagues/[leagueId]/teams/[rosterId]">;

// The route's params are only known at request time (no generateStaticParams), so the whole
// page streams in behind one <Suspense> boundary. The analysis read is the league page's
// cached call, so opening a team from its league costs no second API request.
export default function TeamPage({ params }: TeamPageProps) {
  return (
    <Suspense fallback={<TeamSkeleton />}>
      <TeamContent params={params} />
    </Suspense>
  );
}

async function TeamContent({ params }: Pick<TeamPageProps, "params">) {
  const { leagueId, rosterId: rawRosterId } = await params;
  const rosterId = parseRosterId(rawRosterId);
  if (rosterId === undefined) notFound();

  const view = teamPageView(await getLeagueAnalysis(leagueId), rosterId);
  if (view.kind === "not-found") notFound();
  if (view.kind === "problem") {
    return (
      <Problem
        problem={view.problem}
        selfHref={`/leagues/${encodeURIComponent(leagueId)}/teams/${rosterId}`}
      />
    );
  }

  const { analysis, team } = view;
  return (
    <>
      <TeamHeader analysis={analysis} team={team} />
      <PositionStrip teams={analysis.teams} rosterId={team.roster_id} />
      <RosterTable
        players={team.players}
        caption={`${team.team_name ?? team.manager} roster, grouped by position`}
      />
      <NeedsSurplus team={team} />
      {/* Each streams separately, so a slow trade search never holds the roster back. */}
      <Suspense
        fallback={
          <TargetsSkeleton leagueId={leagueId} rosterId={team.roster_id} />
        }
      >
        <TargetsSection leagueId={leagueId} rosterId={team.roster_id} />
      </Suspense>
      <Suspense fallback={<WaiversSkeleton />}>
        <WaiversSection leagueId={leagueId} rosterId={team.roster_id} />
      </Suspense>
    </>
  );
}

/**
 * The league couldn't be analyzed, so there is no team to show. The league page would show
 * the same problem, so the way out is the league picker.
 */
function Problem({
  problem,
  selfHref,
}: {
  problem: TeamProblem;
  selfHref: string;
}) {
  return (
    <div className="pt-8 sm:pt-12">
      <h1 className="font-display text-3xl leading-tight font-bold text-balance sm:text-4xl">
        {problem.title}
      </h1>
      <p className="mt-3 max-w-prose text-pretty text-ink-muted">
        {problem.message}
      </p>
      <p className="mt-6 flex flex-wrap gap-x-6 gap-y-2 text-sm font-semibold">
        {problem.retry ? (
          // A full page load (not a client navigation), so nothing cached is reused.
          <a href={selfHref} className={TEXT_LINK_CLASSES}>
            Try again
          </a>
        ) : null}
        <Link href="/leagues" className={TEXT_LINK_CLASSES}>
          Pick another league
        </Link>
      </p>
      {problem.code ? (
        <p className="mt-4 font-mono text-xs text-ink-muted">{problem.code}</p>
      ) : null}
    </div>
  );
}
