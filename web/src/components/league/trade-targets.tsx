import Link from "next/link";

import { formatCount, formatPoints } from "@/components/rankings/format";
import type { components } from "@/lib/api/schema";

import { PositionSquare } from "./position-square";
import { SignedDelta } from "./signed-delta";
import {
  LABEL_CLASSES,
  SECTION_TITLE_CLASSES,
  TEXT_LINK_CLASSES,
} from "./styles";
import { tradeBuilderHref } from "./trade-href";

type TradeTargetsResponse = components["schemas"]["TradeTargetsResponse"];
type Suggestion = components["schemas"]["TradeSuggestionOut"];
type PlayerRef = components["schemas"]["PlayerRef"];

export const TARGETS_TITLE_ID = "targets-title";

/** The section's heading and the honest framing, shared by the loaded, loading and failed states. */
export function TradeTargetsHeading({
  leagueId,
  rosterId,
}: {
  leagueId: string;
  rosterId: number;
}) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
      <div>
        <h2 id={TARGETS_TITLE_ID} className={SECTION_TITLE_CLASSES}>
          Trade targets
        </h2>
        <p className="mt-1 max-w-prose text-sm text-pretty text-ink-muted">
          Trades the model suggests: each raises this team’s best weekly lineup
          without lowering the partner’s, at a market price within 15%. They are
          model suggestions, not offers anyone has made.
        </p>
      </div>
      <Link
        href={tradeBuilderHref(leagueId, { a: rosterId })}
        className={`text-sm font-semibold ${TEXT_LINK_CLASSES}`}
      >
        Trade builder
      </Link>
    </div>
  );
}

function PlayerList({ players }: { players: PlayerRef[] }) {
  return (
    <ul className="mt-1 space-y-1">
      {players.map((player) => (
        <li key={player.player_id} className="flex items-center gap-2">
          <PositionSquare position={player.position} />
          <span className="font-semibold text-ink">{player.name}</span>
          <span className="text-xs text-ink-muted">
            {player.position} · {player.team ?? "FA"}
          </span>
        </li>
      ))}
    </ul>
  );
}

function SuggestionRow({
  suggestion,
  leagueId,
  rosterId,
}: {
  suggestion: Suggestion;
  leagueId: string;
  rosterId: number;
}) {
  const href = tradeBuilderHref(leagueId, {
    a: rosterId,
    b: suggestion.partner_roster_id,
    give: suggestion.give.map((player) => player.player_id),
    get: suggestion.get.map((player) => player.player_id),
  });
  // The two lineup deltas are already shown above, so their driver sentences would repeat them.
  const reasons = suggestion.drivers.filter(
    (driver) => driver.kind !== "lineup_change",
  );

  return (
    <li className="border-t border-rule py-4 first:border-t-0">
      <p className="text-sm text-ink-muted">
        With{" "}
        <span className="font-semibold text-ink">
          {suggestion.partner_manager}
        </span>
      </p>
      <div className="mt-2 grid gap-3 sm:grid-cols-2 sm:gap-6">
        <div>
          <p className={LABEL_CLASSES}>You give</p>
          <PlayerList players={suggestion.give} />
        </div>
        <div>
          <p className={LABEL_CLASSES}>You get</p>
          <PlayerList players={suggestion.get} />
        </div>
      </div>
      <dl className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-sm">
        <div className="flex gap-2">
          <dt className="text-ink-muted">Your lineup</dt>
          <dd>
            <SignedDelta change={suggestion.my_lineup_change} unit="pts/wk" />
          </dd>
        </div>
        <div className="flex gap-2">
          <dt className="text-ink-muted">
            {suggestion.partner_manager}’s lineup
          </dt>
          <dd>
            <SignedDelta
              change={suggestion.partner_lineup_change}
              unit="pts/wk"
            />
          </dd>
        </div>
        <div className="flex gap-2">
          <dt className="text-ink-muted">Value gap</dt>
          <dd className="font-mono font-medium text-ink">
            {formatPoints(suggestion.value_gap)}
          </dd>
        </div>
      </dl>
      {reasons.length > 0 ? (
        <ul
          aria-label="Why"
          className="mt-2 space-y-0.5 text-sm text-ink-muted"
        >
          {reasons.map((driver, index) => (
            <li key={`${driver.kind}-${driver.side ?? "none"}-${index}`}>
              {driver.label}
            </li>
          ))}
        </ul>
      ) : null}
      <Link
        href={href}
        className={`mt-3 inline-block text-sm font-semibold ${TEXT_LINK_CLASSES}`}
      >
        Open in trade builder
      </Link>
    </li>
  );
}

/**
 * The suggested trades for one team, best for this team first, as a ruled list. Each row
 * names both sides, both lineup changes, the reasons, and a prefilled builder link.
 */
export function TradeTargets({
  targets,
  leagueId,
}: {
  targets: TradeTargetsResponse;
  leagueId: string;
}) {
  const checked = `Checked ${formatCount(targets.searched)} trades`;
  if (targets.suggestions.length === 0) {
    return (
      <p className="mt-4 border-y border-rule py-5 text-sm text-pretty text-ink-muted">
        {checked}; none raises this lineup at a fair price without costing the
        partner. Try your own idea in the trade builder.
      </p>
    );
  }
  return (
    <>
      <ul className="mt-4 border-y border-rule">
        {targets.suggestions.map((suggestion) => (
          <SuggestionRow
            key={`${suggestion.partner_roster_id}-${suggestion.give.map((p) => p.player_id).join(",")}-${suggestion.get.map((p) => p.player_id).join(",")}`}
            suggestion={suggestion}
            leagueId={leagueId}
            rosterId={targets.roster_id}
          />
        ))}
      </ul>
      <p className="mt-2 text-xs text-ink-muted">
        {checked} with the other teams · lineup points are projected per week
        for the rest of the season.
      </p>
    </>
  );
}
