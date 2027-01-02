import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { getLeagueAnalysis } from "@/app/leagues/[leagueId]/data";
import { leagueHref } from "@/components/league/href";
import { LeagueTradeBuilder } from "@/components/league/league-trade-builder";
import {
  analysisProblem,
  LeagueProblem,
} from "@/components/league/league-problem";
import { ListSkeleton } from "@/components/league/section-states";
import { TEXT_LINK_CLASSES } from "@/components/league/styles";
import {
  parseTradeQuery,
  tradeBuilderHref,
} from "@/components/league/trade-href";
import { formatDate } from "@/components/rankings/format";
import { PageHeader } from "@/components/ui/page-header";

export const metadata: Metadata = {
  title: "Trade builder",
  description:
    "Build a trade between two teams in a Sleeper league and see the market verdict plus how each team's best weekly lineup changes.",
};

type TradePageProps = PageProps<"/leagues/[leagueId]/trade">;

const DESCRIPTION =
  "Pick two teams and tick what each gives away. You’ll get the market verdict and how both teams’ best weekly lineups change, including anyone a team must drop to make room.";

// The league id and the prefill are only known at request time, so the page streams in
// behind one <Suspense>. The rosters come from the league page's cached analysis.
export default function TradePage({ params, searchParams }: TradePageProps) {
  return (
    <>
      <PageHeader title="Trade builder" description={DESCRIPTION} />
      <Suspense fallback={<ListSkeleton label="Loading rosters…" rows={6} />}>
        <TradeContent params={params} searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function TradeContent({ params, searchParams }: TradePageProps) {
  const [{ leagueId }, search] = await Promise.all([params, searchParams]);
  const query = parseTradeQuery(search);
  const result = await getLeagueAnalysis(leagueId);

  if (result.kind !== "ok") {
    return (
      <LeagueProblem
        problem={analysisProblem(result)}
        retryHref={tradeBuilderHref(leagueId, query)}
      />
    );
  }

  const { league, teams } = result.data;
  return (
    <div className="pb-12">
      <p className="mb-6 text-sm text-ink-muted">
        <Link
          href={leagueHref(leagueId)}
          className={`font-semibold ${TEXT_LINK_CLASSES}`}
        >
          {league.name}
        </Link>
        {" · "}values as of{" "}
        <time dateTime={result.data.snapshot_date}>
          {formatDate(result.data.snapshot_date)}
        </time>
      </p>
      {teams.length < 2 ? (
        <p className="border-y border-rule py-6 text-sm text-ink-muted">
          A trade needs two teams with players, and this league has fewer.
        </p>
      ) : (
        <LeagueTradeBuilder leagueId={leagueId} teams={teams} initial={query} />
      )}
    </div>
  );
}
