"use client";

import { useMemo, useRef, useState } from "react";

import {
  evaluateLeagueTrade,
  type LeagueTradeOutcome,
  type LeagueTradeProblem,
} from "@/components/league/evaluate-league-trade";
import { impactScale, LineupImpact } from "@/components/league/lineup-impact";
import type { Team } from "@/components/league/types";
import { YouTag } from "@/components/league/you-tag";
import { SwapIcon } from "@/components/shell/wordmark";
import { Callout } from "@/components/ui/callout";
import { Spinner } from "@/components/ui/spinner";
import {
  ACTION_CLASSES,
  FIELD_CLASSES,
  MESSAGE_CLASSES,
  PANEL_CLASSES,
  QUIET_ACTION_CLASSES,
  SECTION_TITLE_CLASSES,
} from "@/components/ui/styles";
import { browserApi, type ApiClient } from "@/lib/api/client";
import { describeFormat, type LeagueFormatParams } from "@/lib/league-format";

import {
  evaluateTrade,
  type EvaluationProblem,
  type TradeEvaluation,
} from "./evaluate-trade";
import { EvaluationProblemPanel } from "./evaluation-problem";
import {
  findOffRoster,
  marketFormat,
  ownerOf,
  partnerFromPicks,
  rosterIds,
  splitByRoster,
  type OffRoster,
} from "./league-rules";
import type { SyncedLeague } from "./league-sync";
import { useLineupPreview, type PreviewRequest } from "./lineup-preview";
import { PlayerPicker } from "./player-picker";
import { TeamComparison } from "./team-comparison";
import { TradeResult, verdictSummary } from "./trade-result";
import {
  TEAM_NAME,
  type PlayerRef,
  type TeamNames,
  type TradePicks,
  type TradeSide,
} from "./trade-rules";

const EMPTY_PICKS: TradePicks = { a: [], b: [] };

/** A verdict and who it is about: Team B may have become someone else since. */
interface Verdict {
  evaluation: TradeEvaluation;
  names: TeamNames;
}

type Problem =
  | { kind: "market"; problem: EvaluationProblem }
  | { kind: "league"; problem: LeagueTradeProblem };

/** Each state remembers the `key` (trade + format + teams) it was computed for. */
type EvaluationState =
  | { status: "idle" }
  | { status: "loading"; key: string; previous: Verdict | null }
  | { status: "done"; key: string; verdict: Verdict }
  | { status: "failed"; key: string; problem: Problem };

/** What a verdict depends on. When it changes, the verdict on screen is out of date. */
function tradeKey(
  picks: TradePicks,
  format: LeagueFormatParams,
  teams: readonly unknown[],
): string {
  return JSON.stringify([
    picks.a.map((player) => player.player_id),
    picks.b.map((player) => player.player_id),
    format.teams,
    format.ppr,
    format.superflex,
    ...teams,
  ]);
}

function lastVerdict(state: EvaluationState): Verdict | null {
  if (state.status === "done") return state.verdict;
  if (state.status === "loading") return state.previous;
  return null;
}

const LIST = new Intl.ListFormat("en-US", {
  style: "long",
  type: "conjunction",
});

/**
 * The trade calculator: two sides, an Evaluate button, and the verdict.
 *
 * It needs no account. With a league synced (`league`), Team A is the visitor's roster and
 * Team B is whichever league mate they pick, from the menu or by adding one of that team's
 * players. The two are then compared side by side, and what the trade does to both lineups
 * is kept up to date as it is built.
 *
 * Why the verdict still waits for a button: trades get built one player at a time, and an
 * automatic verdict would flip back and forth on half-built trades. If the trade, the teams
 * or the format change after a verdict, it stays on screen, dimmed and marked out of date,
 * until the next evaluation.
 */
export function TradeCalculator({
  format: pickedFormat,
  league = null,
  onRefreshLeague,
  client = browserApi,
}: {
  /** The format from the picker. A synced league's own format replaces it. */
  format: LeagueFormatParams;
  league?: SyncedLeague | null;
  onRefreshLeague?: () => void;
  /** The API client; tests pass one with a fake fetch. */
  client?: ApiClient;
}) {
  const [picks, setPicks] = useState<TradePicks>(EMPTY_PICKS);
  const [partnerId, setPartnerId] = useState<number | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [state, setState] = useState<EvaluationState>({ status: "idle" });
  const inFlight = useRef<AbortController | null>(null);

  // Syncing, switching, refreshing and disconnecting all hand over a new `league`. The
  // players already picked stay; who Team B is gets worked out again (adjusting state while
  // rendering is React's way to do this without showing a frame of the wrong team).
  const [seenLeague, setSeenLeague] = useState<SyncedLeague | null>(null);
  if (league !== seenLeague) {
    setSeenLeague(league);
    setNotice(null);
    const sameLeague =
      league !== null &&
      seenLeague?.analysis.league.league_id ===
        league.analysis.league.league_id;
    const stillThere = league?.analysis.teams.some(
      (team) =>
        team.roster_id === partnerId &&
        team.roster_id !== league.mine.roster_id,
    );
    if (!(sameLeague && stillThere)) {
      setPartnerId(
        league === null
          ? null
          : (partnerFromPicks(picks.b, league.analysis.teams, league.mine)
              ?.roster_id ?? null),
      );
    }
  }

  const teams = league?.analysis.teams ?? [];
  const mine = league?.mine ?? null;
  const partner = teams.find((team) => team.roster_id === partnerId) ?? null;
  const names: TeamNames = {
    a: mine?.manager ?? TEAM_NAME.a,
    b: partner?.manager ?? TEAM_NAME.b,
  };
  const format =
    league === null
      ? pickedFormat
      : marketFormat(league.analysis.league.league_format);

  const offRoster =
    mine !== null && partner !== null
      ? findOffRoster(picks, mine, partner)
      : null;
  const hasPicks = picks.a.length + picks.b.length > 0;

  // Memoized because a new object means a new request (see useLineupPreview).
  const leagueTrade = useMemo<PreviewRequest | null>(() => {
    if (league === null || partnerId === null) return null;
    const other = league.analysis.teams.find((t) => t.roster_id === partnerId);
    if (
      other === undefined ||
      picks.a.length + picks.b.length === 0 ||
      findOffRoster(picks, league.mine, other) !== null
    ) {
      return null;
    }
    return {
      leagueId: league.analysis.league.league_id,
      a: league.mine.roster_id,
      b: partnerId,
      give: picks.a.map((player) => player.player_id),
      get: picks.b.map((player) => player.player_id),
    };
  }, [league, partnerId, picks]);
  const preview = useLineupPreview(client, leagueTrade);
  const impact = preview.outcome?.ok ? preview.outcome.trade : null;

  const key = tradeKey(picks, format, [
    league?.analysis.league.league_id ?? null,
    mine?.roster_id ?? null,
    partnerId,
  ]);
  const isCurrent = state.status !== "idle" && state.key === key;
  const loading = state.status === "loading";
  const missing = (["a", "b"] as const).filter(
    (side) => picks[side].length === 0,
  );
  const ready = missing.length === 0;

  function refusal(side: TradeSide, player: PlayerRef): string | null {
    const owner = ownerOf(player.player_id, teams);
    const opponent = side === "a" ? partner : mine;
    if (owner === null || owner.roster_id !== opponent?.roster_id) return null;
    return `${player.name} is on ${owner.manager}'s roster, so add them to ${owner.manager}'s side instead.`;
  }

  function add(side: TradeSide, player: PlayerRef) {
    setPicks((current) => ({ ...current, [side]: [...current[side], player] }));
    setNotice(null);
    if (side === "b" && mine !== null && partner === null) {
      // Nobody picked yet: the player says whose team this is.
      const owner = partnerFromPicks([player], teams, mine);
      if (owner !== null) {
        setPartnerId(owner.roster_id);
        setNotice(`Team B is now ${owner.manager}, who has ${player.name}.`);
      }
    }
  }

  function remove(side: TradeSide, playerId: string) {
    setNotice(null);
    setPicks((current) => ({
      ...current,
      [side]: current[side].filter((player) => player.player_id !== playerId),
    }));
  }

  function choosePartner(rosterId: number | null) {
    setPartnerId(rosterId);
    setNotice(null);
    const next = teams.find((team) => team.roster_id === rosterId);
    if (next === undefined) return;
    const { kept, removed } = splitByRoster(picks.b, next);
    if (removed.length === 0) return;
    setPicks({ ...picks, b: kept });
    setNotice(
      `Removed ${LIST.format(removed.map((player) => player.name))}: not on ${next.manager}'s roster.`,
    );
  }

  function clear() {
    inFlight.current?.abort();
    setPicks(EMPTY_PICKS);
    setNotice(null);
    setState({ status: "idle" });
  }

  function settle(requestKey: string, outcome: LeagueTradeOutcome) {
    setState(
      outcome.ok
        ? {
            status: "done",
            key: requestKey,
            verdict: { evaluation: outcome.trade.market, names },
          }
        : {
            status: "failed",
            key: requestKey,
            problem: { kind: "league", problem: outcome.problem },
          },
    );
  }

  async function evaluate() {
    // A newer press (or Clear) supersedes any request still running.
    inFlight.current?.abort();
    const requestKey = key;
    if (preview.outcome?.ok) {
      // The lineup preview already asked about this exact trade; its answer has the verdict.
      settle(requestKey, preview.outcome);
      return;
    }
    const controller = new AbortController();
    inFlight.current = controller;
    setState((current) => ({
      status: "loading",
      key: requestKey,
      previous: lastVerdict(current),
    }));

    if (leagueTrade !== null) {
      const outcome = await evaluateLeagueTrade(
        client,
        leagueTrade.leagueId,
        leagueTrade,
        controller.signal,
      );
      if (!controller.signal.aborted) settle(requestKey, outcome);
      return;
    }

    const outcome = await evaluateTrade(
      client,
      picks,
      format,
      controller.signal,
    );
    if (controller.signal.aborted) return;
    setState(
      outcome.ok
        ? {
            status: "done",
            key: requestKey,
            verdict: { evaluation: outcome.evaluation, names },
          }
        : {
            status: "failed",
            key: requestKey,
            problem: { kind: "market", problem: outcome.problem },
          },
    );
  }

  let hint: string;
  if (ready) hint = `Values for ${describeFormat(format)}.`;
  else if (league !== null && partner === null && picks.b.length === 0) {
    hint = "Pick Team B, or add one of their players and we’ll find the team.";
  } else if (missing.length === 2) {
    hint = "Add at least one player to each side.";
  } else {
    hint = `Add at least one player to ${names[missing[0] ?? "a"]}.`;
  }

  let announcement = "";
  if (state.status === "loading") announcement = "Evaluating the trade…";
  else if (state.status === "done" && isCurrent) {
    announcement = verdictSummary(
      state.verdict.evaluation,
      state.verdict.names,
    );
  }

  function rosterLabel(player: PlayerRef): string | null {
    if (league === null) return null;
    return ownerOf(player.player_id, teams)?.manager ?? "Not on a roster";
  }

  const showsLineups = leagueTrade !== null;

  return (
    <div className="space-y-6">
      {mine !== null && partner !== null ? (
        <TeamComparison
          teams={teams}
          a={mine}
          b={partner}
          impactA={impact?.lineup_a}
          impactB={impact?.lineup_b}
        />
      ) : null}

      <div className="relative grid gap-4 md:grid-cols-2">
        {(["a", "b"] as const).map((side) => (
          <PlayerPicker
            key={side}
            side={side}
            picks={picks}
            names={names}
            badge={side === "a" && mine !== null ? <YouTag /> : undefined}
            teamMenu={
              side === "b" && mine !== null ? (
                <PartnerMenu
                  teams={teams.filter(
                    (team) => team.roster_id !== mine.roster_id,
                  )}
                  value={partnerId}
                  onChange={choosePartner}
                />
              ) : undefined
            }
            onAdd={(player) => add(side, player)}
            onRemove={(playerId) => remove(side, playerId)}
            refuse={(player) => refusal(side, player)}
            prefer={rosterIds(side === "a" ? mine : partner)}
            rosterLabel={rosterLabel}
            client={client}
          />
        ))}
        {/* Sits on the gap between the two panels: what one gives, the other gets. */}
        <span
          aria-hidden="true"
          className="absolute top-5 left-1/2 hidden size-10 -translate-x-1/2 place-items-center rounded-full bg-accent text-on-accent ring-4 ring-paper md:grid"
        >
          <SwapIcon className="size-5" />
        </span>
      </div>

      {/* Always mounted, so a screen reader hears the text when it arrives. */}
      <div role="status" className="empty:hidden">
        {notice !== null ? <Callout>{notice}</Callout> : null}
      </div>
      {offRoster !== null ? <OffRosterNote offRoster={offRoster} /> : null}

      <div className="flex flex-wrap items-center gap-x-3 gap-y-3">
        <button
          type="button"
          onClick={() => void evaluate()}
          // Stays enabled while loading: disabling a focused button can drop keyboard focus
          // to <body>, and a second press just restarts the request (evaluate() aborts).
          disabled={!ready}
          className={ACTION_CLASSES}
        >
          {loading ? (
            <>
              <Spinner />
              Evaluating…
            </>
          ) : (
            "Evaluate trade"
          )}
        </button>
        {hasPicks ? (
          <button
            type="button"
            onClick={clear}
            className={QUIET_ACTION_CLASSES}
          >
            Clear trade
          </button>
        ) : null}
        <p className="text-sm text-ink-muted">{hint}</p>
      </div>

      <section aria-label="Result" aria-busy={loading}>
        <ResultArea
          state={state}
          isCurrent={isCurrent}
          picks={picks}
          onRetry={() => void evaluate()}
          onRefreshLeague={onRefreshLeague}
          // The lineup preview already fills the space an empty result would explain.
          quiet={showsLineups}
        />
      </section>

      {showsLineups && !(state.status === "failed" && isCurrent) ? (
        <LineupEffect
          outcome={preview.outcome}
          previous={preview.previous}
          names={names}
          onRetry={preview.retry}
          onRefreshLeague={onRefreshLeague}
        />
      ) : null}

      <p role="status" className="sr-only">
        {announcement}
      </p>
    </div>
  );
}

/** Team B as a menu of the other managers. Empty reads "Team B", as it does unsynced. */
function PartnerMenu({
  teams,
  value,
  onChange,
}: {
  teams: readonly Team[];
  value: number | null;
  onChange: (rosterId: number | null) => void;
}) {
  const sorted = [...teams].sort((a, b) => a.manager.localeCompare(b.manager));
  return (
    <select
      aria-label="Team B"
      value={value ?? ""}
      onChange={(event) =>
        onChange(event.target.value === "" ? null : Number(event.target.value))
      }
      // FIELD_CLASSES sets the small size from `sm` up; this is a heading, so it stays large.
      className={`${FIELD_CLASSES} max-w-72 min-w-0 truncate text-xl font-semibold sm:text-xl`}
    >
      <option value="">{TEAM_NAME.b}</option>
      {sorted.map((team) => (
        <option key={team.roster_id} value={team.roster_id}>
          {team.manager}
        </option>
      ))}
    </select>
  );
}

function OffRosterNote({
  offRoster: { player, team },
}: {
  offRoster: OffRoster;
}) {
  return (
    <Callout>
      {player.name} isn’t on {team.manager}’s roster, so this trade gets a value
      verdict only. Lineup changes need everyone on the team giving them away.
    </Callout>
  );
}

/** What the trade does to each team's best lineup, before and after the verdict. */
function LineupEffect({
  outcome,
  previous,
  names,
  onRetry,
  onRefreshLeague,
}: {
  outcome: LeagueTradeOutcome | null;
  previous: LeagueTradeOutcome | null;
  names: TeamNames;
  onRetry: () => void;
  onRefreshLeague?: () => void;
}) {
  const shown = outcome ?? previous;
  return (
    <section aria-labelledby="lineup-effect" aria-busy={outcome === null}>
      <h2 id="lineup-effect" className={SECTION_TITLE_CLASSES}>
        What it does to each lineup
      </h2>
      <p className="mt-1 max-w-prose text-sm text-pretty text-ink-muted">
        Each team’s best weekly lineup before and after, in projected points.
        Updates as you add players.
      </p>
      <div className="mt-4">
        {shown === null ? (
          <p className={MESSAGE_CLASSES}>Working out both lineups…</p>
        ) : shown.ok ? (
          <div
            className={`grid items-start gap-4 transition-opacity duration-200 md:grid-cols-2 ${outcome === null ? "opacity-55" : ""}`}
          >
            {(
              [
                [shown.trade.lineup_a, names.a],
                [shown.trade.lineup_b, names.b],
              ] as const
            ).map(([impact, name]) => (
              <LineupImpact
                key={impact.roster_id}
                impact={impact}
                teamName={name}
                scale={impactScale(shown.trade.lineup_a, shown.trade.lineup_b)}
              />
            ))}
          </div>
        ) : (
          <LeagueTradeProblemPanel
            problem={shown.problem}
            onRetry={onRetry}
            onRefreshLeague={onRefreshLeague}
          />
        )}
      </div>
    </section>
  );
}

const ROSTERS_MOVED = new Set(["PLAYER_NOT_ON_ROSTER", "ROSTER_NOT_FOUND"]);

function LeagueTradeProblemPanel({
  problem,
  onRetry,
  onRefreshLeague,
}: {
  problem: LeagueTradeProblem;
  onRetry: () => void;
  onRefreshLeague?: () => void;
}) {
  // Here the rosters can be read again in place, so the trade doesn't have to be rebuilt.
  const canRefresh =
    onRefreshLeague !== undefined && ROSTERS_MOVED.has(problem.code ?? "");
  return (
    <div role="alert" className={`${PANEL_CLASSES} p-6`}>
      <p className="text-xl font-semibold text-ink">{problem.title}</p>
      <p className="mt-2 max-w-prose text-pretty text-ink-muted">
        {canRefresh
          ? "A player in this trade has moved since the rosters loaded, probably through waivers or another trade. Refresh the rosters to carry on."
          : problem.body}
      </p>
      {canRefresh || problem.retry ? (
        <button
          type="button"
          onClick={canRefresh ? onRefreshLeague : onRetry}
          className={`${ACTION_CLASSES} mt-6`}
        >
          {canRefresh ? "Refresh rosters" : "Try again"}
        </button>
      ) : null}
      {problem.code !== undefined && !canRefresh ? (
        <p className="mt-3 text-xs text-ink-faint">Error code {problem.code}</p>
      ) : null}
    </div>
  );
}

function ResultArea({
  state,
  isCurrent,
  picks,
  onRetry,
  onRefreshLeague,
  quiet,
}: {
  state: EvaluationState;
  isCurrent: boolean;
  picks: TradePicks;
  onRetry: () => void;
  onRefreshLeague?: () => void;
  /** Show nothing, rather than an explanation, when there is no verdict yet. */
  quiet: boolean;
}) {
  const empty = quiet ? null : <EmptyResult />;
  switch (state.status) {
    case "loading":
      return state.previous !== null ? (
        <TradeResult {...state.previous} stale />
      ) : (
        <div
          className={`${PANEL_CLASSES} grid min-h-40 place-items-center p-8 text-ink-muted`}
        >
          <p>Weighing the trade…</p>
        </div>
      );
    case "done":
      return (
        <div className="space-y-3">
          {!isCurrent ? (
            <Callout>
              The trade or league format has changed since this verdict.
              Evaluate again to update it.
            </Callout>
          ) : null}
          <TradeResult {...state.verdict} stale={!isCurrent} />
        </div>
      );
    case "failed":
      // A problem only applies to the trade it came from; once that changes, start fresh.
      if (!isCurrent) return empty;
      return state.problem.kind === "market" ? (
        <EvaluationProblemPanel
          problem={state.problem.problem}
          picks={picks}
          onRetry={onRetry}
        />
      ) : (
        <LeagueTradeProblemPanel
          problem={state.problem.problem}
          onRetry={onRetry}
          onRefreshLeague={onRefreshLeague}
        />
      );
    case "idle":
      return empty;
  }
}

function EmptyResult() {
  return (
    <div className={`${PANEL_CLASSES} flex min-h-40 items-center p-6`}>
      <p className="max-w-md text-pretty text-ink-muted">
        Add players to both sides, then evaluate. You&apos;ll see who gets more
        value, by how much, and every reason behind the verdict.
      </p>
    </div>
  );
}
