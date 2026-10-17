import type { Metadata } from "next";
import { Suspense } from "react";

import { leaguesHref } from "@/components/league/href";
import {
  invalidUsernameProblem,
  LeagueProblem,
} from "@/components/league/league-problem";
import { LeagueListSkeleton } from "@/components/league/league-skeletons";
import { UserLeaguesView } from "@/components/league/user-leagues-view";
import { UsernameForm } from "@/components/league/username-form";
import { PageHeader } from "@/components/ui/page-header";

import { getUserLeagues } from "./data";
import { parseUsername } from "./query";

export const metadata: Metadata = {
  title: "Your leagues",
  description:
    "Import a Sleeper league and see every team ranked by its starting lineup and by position group.",
};

type LeaguesPageProps = PageProps<"/leagues">;

// The heading and an empty username field are the prerendered static shell. Everything
// that reads `?username=` (a request-time API) sits behind <Suspense>: the field fills in
// as soon as the URL is read, the league list once Sleeper answers through the API.
export default function LeaguesPage({ searchParams }: LeaguesPageProps) {
  return (
    <>
      <PageHeader
        title="Your leagues"
        description="Enter your Sleeper username to see this season’s leagues, then pick one to rank every team in it."
      >
        <Suspense fallback={<UsernameForm />}>
          <UsernameField searchParams={searchParams} />
        </Suspense>
      </PageHeader>
      <Suspense fallback={<LeagueListSkeleton />}>
        <LeaguesResults searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function UsernameField({
  searchParams,
}: Pick<LeaguesPageProps, "searchParams">) {
  const query = parseUsername((await searchParams).username);
  return (
    <UsernameForm
      username={query.kind === "none" ? undefined : query.username}
    />
  );
}

async function LeaguesResults({
  searchParams,
}: Pick<LeaguesPageProps, "searchParams">) {
  const query = parseUsername((await searchParams).username);
  switch (query.kind) {
    case "none":
      return null;
    case "invalid":
      // Never sent to the API: it can't be a Sleeper username.
      return (
        <LeagueProblem
          problem={invalidUsernameProblem(query.username)}
          retryHref={leaguesHref()}
        />
      );
    case "valid":
      return (
        <UserLeaguesView
          result={await getUserLeagues(query.username)}
          username={query.username}
        />
      );
  }
}
