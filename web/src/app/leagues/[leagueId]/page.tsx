import type { Metadata } from "next";
import { Suspense } from "react";

import { parseOwner } from "@/app/leagues/query";
import { LeagueAnalysisView } from "@/components/league/league-analysis-view";
import { LeagueAnalysisSkeleton } from "@/components/league/league-skeletons";

import { getLeagueAnalysis } from "./data";

export const metadata: Metadata = {
  title: "League analysis",
  description:
    "Every team in a Sleeper league ranked by its best lineup's projected points, and by position group.",
};

type LeaguePageProps = PageProps<"/leagues/[leagueId]">;

// The league id and `?owner=` are only known at request time, so the whole page streams
// in behind one <Suspense> boundary. The analysis read is cached per league and shared
// with the team pages (see ./data.ts).
export default function LeaguePage({ params, searchParams }: LeaguePageProps) {
  return (
    <Suspense fallback={<LeagueAnalysisSkeleton />}>
      <LeagueContent params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function LeagueContent({ params, searchParams }: LeaguePageProps) {
  const [{ leagueId }, search] = await Promise.all([params, searchParams]);
  return (
    <LeagueAnalysisView
      result={await getLeagueAnalysis(leagueId)}
      leagueId={leagueId}
      owner={parseOwner(search.owner)}
    />
  );
}
