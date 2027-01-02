"use client";

import { useRef, useState } from "react";

import {
  TradeResult,
  verdictSummary,
} from "@/components/calculator/trade-result";
import type { TeamNames } from "@/components/calculator/trade-rules";
import { formatPoints, NO_PROJECTION } from "@/components/rankings/format";
import { browserApi, type ApiClient } from "@/lib/api/client";

import {
  evaluateLeagueTrade,
  type LeagueTrade,
  type LeagueTradeProblem,
  type LeagueTradeSelection,
} from "./evaluate-league-trade";
import { teamLabel } from "./format";
import { impactScale, LineupImpact } from "./lineup-impact";
import { PlayerName } from "@/components/rankings/player-name";
import { Callout } from "@/components/ui/callout";
import {
  FIELD_CLASSES,
  MESSAGE_CLASSES,
  PANEL_CLASSES,
  SEGMENTED_CLASSES,
  SEGMENT_CURRENT_CLASSES,
  SEGMENT_IDLE_CLASSES,
} from "@/components/ui/styles";
import { ACTION_CLASSES, LABEL_CLASSES } from "@/components/ui/styles";
import { MAX_TRADE_PLAYERS, type TradeQuery } from "./trade-href";
import type { Team } from "./types";

type Side = "a" | "b";

/** A verdict and who it is about: the pickers may have moved to other teams since. */
type NamedTrade = { trade: LeagueTrade; names: TeamNames };

type EvaluationState =
  | { status: "idle" }
  | { status: "loading"; key: string; previous: NamedTrade | null }
  | { status: "done"; key: string; result: NamedTrade }
  | { status: "failed"; key: string; problem: LeagueTradeProblem };

/** What a result depends on; when it changes, the result on screen is out of date. */
function selectionKey(selection: LeagueTradeSelection): string {
  return JSON.stringify([
    selection.a,
    selection.b,
    [...selection.give].sort(),
    [...selection.get].sort(),
  ]);
}

function onRoster(team: Team | undefined, ids: readonly string[]): string[] {
  const rostered = new Set(team?.players.map((p) => p.player.player_id));
  return ids.filter((id) => rostered.has(id)).slice(0, MAX_TRADE_PLAYERS);
}

/** The starting selection from the query string: unknown rosters and players are dropped. */
export function initialSelection(
  teams: readonly Team[],
  query: TradeQuery,
): { a: number | null; b: number | null; give: string[]; get: string[] } {
  const find = (id: number | undefined) =>
    teams.find((team) => team.roster_id === id);
  const teamA = find(query.a) ?? teams[0];
  const teamB = query.b !== query.a ? find(query.b) : undefined;
  return {
    a: teamA?.roster_id ?? null,
    b: teamB?.roster_id ?? null,
    give: onRoster(teamA, query.give),
    get: onRoster(teamB, query.get),
  };
}

/**
 * The lineup-aware trade builder: pick both teams, tick what each gives away, Evaluate. Like the
 * calculator, it evaluates on a button press, and a result that no longer matches the
 * selection stays on screen dimmed and marked out of date.
 */
export function LeagueTradeBuilder({
  leagueId,
  teams,
  initial,
  client = browserApi,
}: {
  leagueId: string;
  teams: readonly Team[];
  initial: TradeQuery;
  client?: ApiClient;
}) {
  const [start] = useState(() => initialSelection(teams, initial));
  const [a, setA] = useState(start.a);
  const [b, setB] = useState(start.b);
  const [give, setGive] = useState(start.give);
  const [get, setGet] = useState(start.get);
  const [view, setView] = useState<Side>("a");
  const [state, setState] = useState<EvaluationState>({ status: "idle" });
  const inFlight = useRef<AbortController | null>(null);

  const teamA = teams.find((team) => team.roster_id === a);
  const teamB = teams.find((team) => team.roster_id === b);
  // Usernames, not team names: they are how league mates know each other, and two teams can
  // share a team name.
  const names: TeamNames = {
    a: teamA?.manager ?? "Your team",
    b: teamB?.manager ?? "Trade partner",
  };

  const selection: LeagueTradeSelection | null =
    a !== null && b !== null ? { a, b, give, get } : null;
  const key = selection ? selectionKey(selection) : "";
  const isCurrent = state.status !== "idle" && state.key === key;
  const ready = selection !== null && give.length + get.length > 0;
  const loading = state.status === "loading";

  function chooseA(rosterId: number) {
    setA(rosterId);
    setGive([]);
    if (rosterId === b) {
      setB(null);
      setGet([]);
    }
  }

  function chooseB(rosterId: number | null) {
    setB(rosterId);
    setGet([]);
  }

  function toggle(side: Side, playerId: string) {
    const update = side === "a" ? setGive : setGet;
    update((current) =>
      current.includes(playerId)
        ? current.filter((id) => id !== playerId)
        : current.length < MAX_TRADE_PLAYERS
          ? [...current, playerId]
          : current,
    );
  }

  async function evaluate() {
    if (!selection) return;
    inFlight.current?.abort();
    const controller = new AbortController();
    inFlight.current = controller;
    const requestKey = key;
    setState((current) => ({
      status: "loading",
      key: requestKey,
      previous:
        current.status === "done"
          ? current.result
          : current.status === "loading"
            ? current.previous
            : null,
    }));
    const outcome = await evaluateLeagueTrade(
      client,
      leagueId,
      selection,
      controller.signal,
    );
    if (controller.signal.aborted) return;
    setState(
      outcome.ok
        ? {
            status: "done",
            key: requestKey,
            result: { trade: outcome.trade, names },
          }
        : { status: "failed", key: requestKey, problem: outcome.problem },
    );
  }

  let hint: string;
  if (b === null) hint = "Pick a trade partner.";
  else if (!ready) hint = "Tick at least one player on either side.";
  else hint = `${names.a} gives ${give.length}, gets ${get.length}.`;

  return (
    <div className="space-y-8">
      <div className="grid gap-4 sm:grid-cols-2">
        <TeamSelect
          label="Your team"
          value={a}
          teams={teams}
          onChange={(id) => id !== null && chooseA(id)}
        />
        <TeamSelect
          label="Trade partner"
          value={b}
          teams={teams.filter((team) => team.roster_id !== a)}
          onChange={chooseB}
          placeholder="Pick a team"
        />
      </div>

      {/* Phones show one roster at a time; from md up they sit side by side. */}
      <div
        role="group"
        aria-label="Roster shown"
        className={`${SEGMENTED_CLASSES} grid w-full grid-cols-2 md:hidden`}
      >
        {(["a", "b"] as const).map((side) => (
          <button
            key={side}
            type="button"
            aria-pressed={view === side}
            onClick={() => setView(side)}
            className={`h-11 truncate rounded-md px-3 text-sm font-semibold ${view === side ? SEGMENT_CURRENT_CLASSES : SEGMENT_IDLE_CLASSES}`}
          >
            {names[side]}
          </button>
        ))}
      </div>

      <div className="grid items-start gap-4 md:grid-cols-2">
        <div className={`${view === "a" ? "" : "hidden"} min-w-0 md:block`}>
          <RosterPicker
            legend={`${names.a} gives`}
            team={teamA}
            picked={give}
            onToggle={(id) => toggle("a", id)}
          />
        </div>
        <div className={`${view === "b" ? "" : "hidden"} min-w-0 md:block`}>
          {teamB ? (
            <RosterPicker
              legend={`${names.b} gives`}
              team={teamB}
              picked={get}
              onToggle={(id) => toggle("b", id)}
            />
          ) : (
            <p className={MESSAGE_CLASSES}>
              Pick a trade partner to see their roster.
            </p>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
        <button
          type="button"
          onClick={() => void evaluate()}
          disabled={!ready}
          className={ACTION_CLASSES}
        >
          {loading ? "Evaluating…" : "Evaluate trade"}
        </button>
        <p className="text-sm text-ink-muted">{hint}</p>
      </div>

      <section aria-label="Result" aria-busy={loading}>
        <ResultArea
          state={state}
          isCurrent={isCurrent}
          onRetry={() => void evaluate()}
        />
      </section>

      <p role="status" className="sr-only">
        {loading
          ? "Evaluating the trade…"
          : state.status === "done" && isCurrent
            ? resultSummary(state.result)
            : ""}
      </p>
    </div>
  );
}

/** The result in a few words for screen readers. */
function resultSummary({ trade, names }: NamedTrade): string {
  return `${verdictSummary(trade.market, names)} ${names.a} lineup ${formatPoints(trade.lineup_a.change)} points per week; ${names.b} lineup ${formatPoints(trade.lineup_b.change)}.`;
}

function TeamSelect({
  label,
  value,
  teams,
  onChange,
  placeholder,
}: {
  label: string;
  value: number | null;
  teams: readonly Team[];
  onChange: (rosterId: number | null) => void;
  placeholder?: string;
}) {
  return (
    <label className="block">
      <span className={LABEL_CLASSES}>{label}</span>
      <select
        value={value ?? ""}
        onChange={(event) =>
          onChange(
            event.target.value === "" ? null : Number(event.target.value),
          )
        }
        className={`${FIELD_CLASSES} mt-1 block`}
      >
        {placeholder ? <option value="">{placeholder}</option> : null}
        {teams.map((team) => (
          <option key={team.roster_id} value={team.roster_id}>
            {teamLabel(team)}
            {team.team_name ? ` (${team.manager})` : ""}
          </option>
        ))}
      </select>
    </label>
  );
}

function RosterPicker({
  legend,
  team,
  picked,
  onToggle,
}: {
  legend: string;
  team: Team | undefined;
  picked: readonly string[];
  onToggle: (playerId: string) => void;
}) {
  const full = picked.length >= MAX_TRADE_PLAYERS;
  return (
    <fieldset className={`${PANEL_CLASSES} overflow-hidden`}>
      {/* Floated so the browser doesn't draw the legend on top of the panel's edge. */}
      <legend className="float-left w-full px-4 pt-5 text-xl font-semibold wrap-anywhere text-ink sm:px-6">
        {legend}
      </legend>
      <p className="clear-both px-4 pt-1 pb-4 text-sm text-ink-muted sm:px-6">
        {picked.length} of {MAX_TRADE_PLAYERS} picked
        {full ? " · a side holds at most 10 players" : ""}
      </p>
      <ul className="divide-y divide-rule border-t border-rule">
        {(team?.players ?? []).map(({ player, valued }) => {
          const checked = picked.includes(player.player_id);
          return (
            <li key={player.player_id}>
              <label className="flex min-h-11 cursor-pointer items-center gap-3 px-4 py-2.5 sm:px-6 transition-colors duration-150 hover:bg-paper has-checked:bg-well has-disabled:cursor-not-allowed has-disabled:text-ink-faint">
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={!checked && full}
                  onChange={() => onToggle(player.player_id)}
                  className="size-4.5 shrink-0 accent-ink"
                />
                <span className="min-w-0 flex-1">
                  <PlayerName player={player} />
                </span>
                {valued ? (
                  <span className="text-sm font-semibold">
                    {formatPoints(player.value)}
                  </span>
                ) : (
                  <span className="text-sm text-ink-muted">
                    {NO_PROJECTION}
                  </span>
                )}
              </label>
            </li>
          );
        })}
      </ul>
    </fieldset>
  );
}

function ResultArea({
  state,
  isCurrent,
  onRetry,
}: {
  state: EvaluationState;
  isCurrent: boolean;
  onRetry: () => void;
}) {
  switch (state.status) {
    case "idle":
      return (
        <p className={MESSAGE_CLASSES}>
          Tick the players each team gives away, then evaluate. You’ll see the
          market verdict and how both teams’ best weekly lineups change.
        </p>
      );
    case "loading":
      return state.previous ? (
        <TradeOutcome result={state.previous} stale />
      ) : (
        <p className={MESSAGE_CLASSES}>Weighing the trade…</p>
      );
    case "failed":
      return isCurrent ? (
        <div className={MESSAGE_CLASSES}>
          <p className="font-semibold text-ink">{state.problem.title}</p>
          <p className="mt-1 max-w-prose">{state.problem.body}</p>
          {state.problem.retry ? (
            <button
              type="button"
              onClick={onRetry}
              className={`${ACTION_CLASSES} mt-4`}
            >
              Evaluate again
            </button>
          ) : null}
          {state.problem.code ? (
            <p className="mt-3 text-xs text-ink-faint">
              Error code {state.problem.code}
            </p>
          ) : null}
        </div>
      ) : null;
    case "done":
      return (
        <div className="space-y-3">
          {!isCurrent ? (
            <Callout>
              Out of date: the trade has changed since this result. Evaluate
              again to update it.
            </Callout>
          ) : null}
          <TradeOutcome result={state.result} stale={!isCurrent} />
        </div>
      );
  }
}

function TradeOutcome({
  result: { trade, names },
  stale,
}: {
  result: NamedTrade;
  stale: boolean;
}) {
  const scale = impactScale(trade.lineup_a, trade.lineup_b);
  return (
    <div className="space-y-8">
      <div className={stale ? "opacity-55" : ""}>
        <h2 className="text-xl font-semibold text-ink">Lineup impact</h2>
        <p className="mt-1 text-sm text-ink-muted">
          Each team’s best weekly lineup before and after, in projected points
          per week.
        </p>
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          <LineupImpact
            impact={trade.lineup_a}
            teamName={names.a}
            scale={scale}
          />
          <LineupImpact
            impact={trade.lineup_b}
            teamName={names.b}
            scale={scale}
          />
        </div>
      </div>
      <TradeResult evaluation={trade.market} names={names} stale={stale} />
    </div>
  );
}
