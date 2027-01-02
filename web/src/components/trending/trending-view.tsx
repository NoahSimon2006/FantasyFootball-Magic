import { Callout } from "@/components/ui/callout";
import { ACTION_CLASSES, MESSAGE_CLASSES } from "@/components/ui/styles";
import type { ReactNode } from "react";

import { formatDate } from "@/components/rankings/format";
import { hrefWith, type SearchParams } from "@/components/rankings/href";
import { StatePanel } from "@/components/rankings/state-panel";
import type { Outcome } from "@/lib/api/read-api";

import { HistoryNotice } from "./history-notice";
import { MostTradedTable } from "./most-traded-table";
import { MoversTable } from "./movers-table";
import {
  daysBetween,
  isLongGap,
  type MoversHistory,
  type TrendingData,
  type TrendingResponse,
} from "./types";

/**
 * Everything below the controls on /trending, for whichever outcome the API read had.
 * Pure: the page fetches, this renders, so every state can be tested with plain props.
 */
export function TrendingView({
  result,
  days,
  search,
}: {
  result: Outcome<TrendingData>;
  days: number;
  search: SearchParams;
}) {
  if (result.kind === "unavailable") {
    return (
      <StatePanel title="Trending isn’t available yet">
        <p>
          Trending is built from player values and trades, and the values
          haven’t been loaded so far. This page fills in once the first data
          load finishes.
        </p>
      </StatePanel>
    );
  }

  if (result.kind === "error") {
    return (
      <StatePanel
        title="Trending couldn’t load"
        action={
          // A full page load (not a client navigation) so nothing cached in the browser is reused.
          <a
            href={hrefWith("/trending", search, {})}
            className={ACTION_CLASSES}
          >
            Try again
          </a>
        }
      >
        <p>
          The Fantasy Magic data server didn’t answer, so there’s nothing to
          show right now. Check that it’s running, then try again.
        </p>
      </StatePanel>
    );
  }

  const { trending, history } = result.data;

  return (
    <div className="space-y-12">
      <section aria-labelledby="most-traded-title">
        <SectionHeading id="most-traded-title" title="Most traded">
          How many redraft trades each player was part of in the last {days}{" "}
          days, next to the {days} days before.
        </SectionHeading>
        {trending.most_traded.length > 0 ? (
          <MostTradedTable players={trending.most_traded} days={days} />
        ) : (
          <EmptyNote>
            No redraft trades recorded in the last {days} days.
          </EmptyNote>
        )}
      </section>

      {history.kind === "ready" ? (
        <Movers trending={trending} history={history} days={days} />
      ) : (
        <HistoryNotice history={history} days={days} />
      )}

      <p className="text-xs text-ink-muted">
        Trades come from public Sleeper leagues; projections come from Sleeper.
      </p>
    </div>
  );
}

/** Risers and fallers, described by the gap between the two snapshots really compared. */
function Movers({
  trending,
  history,
  days,
}: {
  trending: TrendingResponse;
  history: Extract<MoversHistory, { kind: "ready" }>;
  days: number;
}) {
  const gap = daysBetween(history.comparedTo, history.snapshotDate);
  const span =
    gap === null
      ? `since ${formatDate(history.comparedTo)}`
      : `over ${gap} ${gap === 1 ? "day" : "days"}`;
  return (
    <div className="space-y-6">
      {gap !== null && isLongGap(gap, days) ? (
        <div role="note">
          <Callout>
            Risers and fallers cover {gap} days, not {days}. The newest earlier
            projections that are at least {days} days old are from{" "}
            {formatDate(history.comparedTo)}, so these lists show a much longer
            stretch than the window you picked.
          </Callout>
        </div>
      ) : null}
      <p className="text-sm text-ink-muted">
        Changes {gap === null ? "" : `${span}, `}from{" "}
        <time dateTime={history.comparedTo}>
          {formatDate(history.comparedTo)}
        </time>{" "}
        to{" "}
        <time dateTime={history.snapshotDate}>
          {formatDate(history.snapshotDate)}
        </time>
        . Players are ranked by the change in their own expected rest-of-season
        points, which moves with new projections and with games played. Value is
        shown too, but it also moves when the position&apos;s replacement level
        does, so it isn&apos;t what the lists are ranked by.
      </p>
      <div className="grid gap-x-6 gap-y-12 lg:grid-cols-2">
        <section aria-labelledby="risers-title">
          <SectionHeading id="risers-title" title="Risers">
            Biggest gains in expected points.
          </SectionHeading>
          {trending.risers.length > 0 ? (
            <MoversTable
              moves={trending.risers}
              caption={`Risers: biggest projected-points gains ${span}`}
            />
          ) : (
            <EmptyNote>
              No player&apos;s expected points rose by half a point or more{" "}
              {span}.
            </EmptyNote>
          )}
        </section>
        <section aria-labelledby="fallers-title">
          <SectionHeading id="fallers-title" title="Fallers">
            Biggest drops in expected points.
          </SectionHeading>
          {trending.fallers.length > 0 ? (
            <MoversTable
              moves={trending.fallers}
              caption={`Fallers: biggest projected-points drops ${span}`}
            />
          ) : (
            <EmptyNote>
              No player&apos;s expected points fell by half a point or more{" "}
              {span}.
            </EmptyNote>
          )}
        </section>
      </div>
    </div>
  );
}

function SectionHeading({
  id,
  title,
  children,
}: {
  id: string;
  title: string;
  children: ReactNode;
}) {
  return (
    <div className="mb-4">
      <h2 id={id} className="text-xl font-semibold text-balance text-ink">
        {title}
      </h2>
      <p className="mt-1 text-sm text-pretty text-ink-muted">{children}</p>
    </div>
  );
}

function EmptyNote({ children }: { children: ReactNode }) {
  return <p className={MESSAGE_CLASSES}>{children}</p>;
}
