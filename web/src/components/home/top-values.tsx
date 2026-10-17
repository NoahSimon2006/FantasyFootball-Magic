import Link from "next/link";
import type { ReactNode } from "react";

import { LABEL_CLASSES, TEXT_LINK_CLASSES } from "@/components/league/styles";
import { PositionSquare } from "@/components/league/position-square";
import { formatDate, formatPoints } from "@/components/rankings/format";
import { describeFormat } from "@/lib/league-format";

import type { TopValuesResult } from "./top-values-data";

const TITLE_ID = "top-values-title";
const CELL_CLASSES = "py-2 align-middle";

/** The heading every state shares, so the section keeps its name while loading or failing. */
function Title() {
  return (
    <h2 id={TITLE_ID} className="font-display text-xl font-bold text-ink">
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
    <div role="status" className="mt-3 border-y border-rule py-5">
      <p className="font-semibold text-ink">{title}</p>
      <p className="mt-1 text-sm text-pretty text-ink-muted">{children}</p>
    </div>
  );
}

/**
 * The live top-10 table on the home page: rank, player, value. Ruled rows and mono numerals,
 * no card frame. Each non-data outcome gets its own plain message instead of a blank space.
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
      <table className="mt-3 w-full border-collapse border-y border-rule text-left text-sm">
        <caption className="sr-only">
          Top 10 players by value. {caption}
        </caption>
        <thead>
          <tr>
            <th scope="col" className={`${LABEL_CLASSES} w-10 py-2 text-right`}>
              Rank
            </th>
            <th scope="col" className={`${LABEL_CLASSES} py-2 pl-4`}>
              Player
            </th>
            <th scope="col" className={`${LABEL_CLASSES} py-2 text-right`}>
              Value
            </th>
          </tr>
        </thead>
        <tbody>
          {players.map((player, index) => (
            <tr key={player.player_id} className="border-t border-rule">
              <td
                className={`${CELL_CLASSES} text-right font-mono text-ink-muted`}
              >
                {player.overall_rank ?? index + 1}
              </td>
              <th scope="row" className={`${CELL_CLASSES} pl-4 font-normal`}>
                <span className="font-semibold text-ink">{player.name}</span>{" "}
                <span className="inline-flex items-center gap-1 text-xs whitespace-nowrap text-ink-muted">
                  <PositionSquare position={player.position} />
                  {player.position} · {player.team ?? "FA"}
                </span>
              </th>
              <td
                className={`${CELL_CLASSES} text-right font-mono font-medium text-ink`}
              >
                {formatPoints(player.value)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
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
          <div className="mt-2 h-4 w-56 max-w-full bg-well" />
          <div className="mt-3 border-y border-rule">
            <div className="h-8" />
            {Array.from({ length: 10 }, (_, index) => (
              <div
                key={index}
                className="flex h-9 items-center gap-4 border-t border-rule"
              >
                <div className="h-3 w-6 shrink-0 bg-well" />
                <div className="h-3 flex-1 bg-well" />
                <div className="h-3 w-12 shrink-0 bg-well" />
              </div>
            ))}
          </div>
        </div>
      </div>
    </Frame>
  );
}
