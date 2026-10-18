// The two sections that stream in under a loaded team page, each behind its own <Suspense>
// in page.tsx: the trade search is the slowest call on the page, and waiting for it must
// never hold back the roster above it.
import type { ReactNode } from "react";

import { sectionProblem } from "@/components/league/section-problem";
import {
  ListSkeleton,
  SectionProblemView,
} from "@/components/league/section-states";
import {
  TARGETS_TITLE_ID,
  TradeTargets,
  TradeTargetsHeading,
} from "@/components/league/trade-targets";
import {
  WAIVERS_TITLE_ID,
  WaiverList,
  WaiverListHeading,
} from "@/components/league/waiver-list";

import { getTargets } from "./targets-data";
import { getWaivers } from "./waivers-data";

interface SectionProps {
  leagueId: string;
  rosterId: number;
}

function teamPath({ leagueId, rosterId }: SectionProps): string {
  return `/leagues/${encodeURIComponent(leagueId)}/teams/${rosterId}`;
}

function TargetsFrame({
  children,
  ...props
}: SectionProps & { children: ReactNode }) {
  return (
    <section aria-labelledby={TARGETS_TITLE_ID} className="mt-12">
      <TradeTargetsHeading {...props} />
      {children}
    </section>
  );
}

export function TargetsSkeleton(props: SectionProps) {
  return (
    <TargetsFrame {...props}>
      <ListSkeleton label="Searching for trades…" />
    </TargetsFrame>
  );
}

export async function TargetsSection(props: SectionProps) {
  const result = await getTargets(props.leagueId, props.rosterId);
  return (
    <TargetsFrame {...props}>
      {result.kind === "ok" ? (
        <TradeTargets targets={result.data} leagueId={props.leagueId} />
      ) : (
        <SectionProblemView
          problem={sectionProblem(result, "Trade targets")}
          retryHref={teamPath(props)}
        />
      )}
    </TargetsFrame>
  );
}

function WaiversFrame({ children }: { children: ReactNode }) {
  return (
    <section aria-labelledby={WAIVERS_TITLE_ID} className="mt-12 pb-12">
      <WaiverListHeading />
      {children}
    </section>
  );
}

export function WaiversSkeleton() {
  return (
    <WaiversFrame>
      <ListSkeleton label="Looking for waiver pickups…" />
    </WaiversFrame>
  );
}

export async function WaiversSection(props: SectionProps) {
  const result = await getWaivers(props.leagueId, props.rosterId);
  return (
    <WaiversFrame>
      {result.kind === "ok" ? (
        <WaiverList waivers={result.data} />
      ) : (
        <SectionProblemView
          problem={sectionProblem(result, "Waiver pickups")}
          retryHref={teamPath(props)}
        />
      )}
    </WaiversFrame>
  );
}
