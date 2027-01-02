import Link from "next/link";
import type { ReactNode } from "react";

import {
  MESSAGE_CLASSES,
  TABLE_CELL_CLASSES,
  TABLE_FRAME_CLASSES,
  TABLE_HEAD_CLASSES,
  PANEL_CLASSES,
  TEXT_LINK_CLASSES,
} from "@/components/ui/styles";
import { PlayerName } from "@/components/rankings/player-name";
import { formatDate, formatPoints } from "@/components/rankings/format";
import { describeFormat } from "@/lib/league-format";

import type { TopValuesResult } from "./top-values-data";

const TITLE_ID = "top-values-title";

/** The heading every state shares, so the section keeps its name while loading or failing. */
function Title() {
  return (
    <h2 id={TITLE_ID} className="text-xl font-semibold text-ink">
      Top 10 by value
    </h2>
  );
}

/** Data from Sleeper must be credited wherever it is shown (Sleeper's terms). */
function Credit() {
  return <p className="text-xs text-ink-muted">Data from Sleeper.</p>;
}

function Frame({ children }: { children: ReactNode }) {
  return (
    <section aria-labelledby={TITLE_ID} className="min-w-0">
      {children}
    </section>
  );
}

/** A state with nothing to list: what happened, then the next step. */
function Notice({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div role="status" className={`${MESSAGE_CLASSES} mt-4`}>
      <p className="font-semibold text-ink">{title}</p>
      <p className="mt-1">{children}</p>
    </div>
  );
}

/**
 * The live top-10 table on the home page: rank, player, value. Each non-data outcome gets its own plain message instead of a blank space.
 */
export function TopValues({ result }: { result: TopValuesResult }) {
  if (result.kind === "unavailable") {
    return (
      <Frame>
        <Title />
        <Notice title="No values yet">
          Projections haven’t been loaded, so there’s nothing to rank. They
          appear here after the first data load.
        </Notice>
      </Frame>
    );
  }
  if (result.kind === "error") {
    return (
      <Frame>
        <Title />
        <Notice title="Couldn’t load values">
          The API didn’t answer.{" "}
          <Link href="/" className={TEXT_LINK_CLASSES}>
            Reload the page
          </Link>{" "}
          to try again.
        </Notice>
      </Frame>
    );
  }

  const { players, league_format: format, snapshot_date: date } = result.data;
  if (players.length === 0) {
    return (
      <Frame>
        <Title />
        <Notice title="No players valued">
          The latest projections have no players to rank yet.
        </Notice>
      </Frame>
    );
  }

  const caption = `${describeFormat(format)}. Values as of ${formatDate(date)}.`;
  return (
    <Frame>
      <Title />
      <p className="mt-1 text-sm text-ink-muted">{caption}</p>
      <div className={`${TABLE_FRAME_CLASSES} mt-4`}>
        <table className="w-full border-collapse text-left text-sm">
          <caption className="sr-only">
            Top 10 players by value. {caption}
          </caption>
          <thead>
            <tr>
              <th
                scope="col"
                className={`${TABLE_HEAD_CLASSES} w-12 text-right`}
              >
                Rank
              </th>
              <th scope="col" className={`${TABLE_HEAD_CLASSES}`}>
                Player
              </th>
              <th scope="col" className={`${TABLE_HEAD_CLASSES} text-right`}>
                Value
              </th>
            </tr>
          </thead>
          <tbody>
            {players.map((player, index) => (
              <tr key={player.player_id} className="border-t border-rule">
                <td
                  className={`${TABLE_CELL_CLASSES} text-right text-ink-muted`}
                >
                  {player.overall_rank ?? index + 1}
                </td>
                <th scope="row" className={`${TABLE_CELL_CLASSES} font-normal`}>
                  <PlayerName player={player} />
                </th>
                <td
                  className={`${TABLE_CELL_CLASSES} text-right font-semibold text-ink`}
                >
                  {formatPoints(player.value)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mt-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <Credit />
        <Link href="/rankings" className={`${TEXT_LINK_CLASSES} text-sm`}>
          All rankings
        </Link>
      </div>
    </Frame>
  );
}

/** Rows shaped like the table, shown while the API answers. */
export function TopValuesSkeleton() {
  return (
    <Frame>
      <Title />
      <div role="status">
        <span className="sr-only">Loading the top 10…</span>
        <div aria-hidden="true" className="motion-safe:animate-pulse">
          <div className="mt-2 h-4 w-56 max-w-full rounded-md bg-well" />
          <div className={`${PANEL_CLASSES} mt-4 overflow-hidden`}>
            <div className="h-10" />
            {Array.from({ length: 10 }, (_, index) => (
              <div
                key={index}
                className="flex h-15 items-center gap-4 border-t border-rule px-4 sm:px-6"
              >
                <div className="h-3 w-6 shrink-0 rounded-md bg-well" />
                <div className="h-4 flex-1 rounded-md bg-well" />
                <div className="h-4 w-12 shrink-0 rounded-md bg-well" />
              </div>
            ))}
          </div>
        </div>
      </div>
    </Frame>
  );
}
