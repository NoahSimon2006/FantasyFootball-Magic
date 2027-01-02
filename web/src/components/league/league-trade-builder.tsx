"use client";

import { useRef, useState } from "react";

import { TradeResult } from "@/components/calculator/trade-result";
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
import { PositionSquare } from "./position-square";
import { ACTION_CLASSES, LABEL_CLASSES } from "./styles";
import { MAX_TRADE_PLAYERS, type TradeQuery } from "./trade-href";
import type { Team } from "./types";

type Side = "a" | "b";

type EvaluationState =
  | { status: "idle" }
  | { status: "loading"; key: string; previous: LeagueTrade | null }
  | { status: "done"; key: string; trade: LeagueTrade }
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
  const nameA = teamA ? teamLabel(teamA) : "Team A";
  const nameB = teamB ? teamLabel(teamB) : "Team B";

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
          ? current.trade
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
        ? { status: "done", key: requestKey, trade: outcome.trade }
        : { status: "failed", key: requestKey, problem: outcome.problem },
    );
  }

  let hint: string;
  if (b === null) hint = "Pick a trade partner.";
  else if (!ready) hint = "Tick at least one player on either side.";
  else hint = `${nameA} gives ${give.length}, gets ${get.length}.`;

  return (
    <div className="space-y-8">
      <div className="grid gap-4 sm:grid-cols-2 sm:gap-6">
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
        className="grid grid-cols-2 border border-rule-strong md:hidden"
      >
        {(["a", "b"] as const).map((side) => (
          <button
            key={side}
            type="button"
            aria-pressed={view === side}
            onClick={() => setView(side)}
            className={`h-11 truncate px-3 text-sm font-semibold ${view === side ? "bg-ink text-paper" : "text-ink"}`}
          >
            {side === "a" ? nameA : nameB}
          </button>
        ))}
      </div>

      <div className="grid md:grid-cols-2 md:divide-x md:divide-rule">
        <div className={`${view === "a" ? "" : "hidden"} md:block md:pr-6`}>
          <RosterPicker
            legend={`${nameA} gives`}
            team={teamA}
            picked={give}
            onToggle={(id) => toggle("a", id)}
          />
        </div>
        <div className={`${view === "b" ? "" : "hidden"} md:block md:pl-6`}>
          {teamB ? (
            <RosterPicker
              legend={`${nameB} gives`}
              team={teamB}
              picked={get}
              onToggle={(id) => toggle("b", id)}
            />
          ) : (
            <p className="border-y border-rule py-5 text-sm text-ink-muted">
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
          className={`${ACTION_CLASSES} disabled:cursor-not-allowed disabled:bg-well disabled:text-ink-faint disabled:hover:no-underline`}
        >
          {loading ? "Evaluating…" : "Evaluate trade"}
        </button>
        <p className="text-sm text-ink-muted">{hint}</p>
      </div>

      <section aria-label="Result" aria-busy={loading}>
        <ResultArea
          state={state}
          isCurrent={isCurrent}
          nameA={nameA}
          nameB={nameB}
          onRetry={() => void evaluate()}
        />
      </section>

      <p role="status" className="sr-only">
        {loading
          ? "Evaluating the trade…"
          : state.status === "done" && isCurrent
            ? `${nameA} lineup ${formatPoints(state.trade.lineup_a.change)} points per week; ${nameB} lineup ${formatPoints(state.trade.lineup_b.change)}.`
            : ""}
      </p>
    </div>
  );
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
        className="mt-1 block h-11 w-full rounded-xs border border-rule-strong bg-card px-3 text-ink"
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
    <fieldset>
      <legend className="font-semibold text-ink">{legend}</legend>
      <p className="mt-1 text-xs text-ink-muted">
        <span className="font-mono">{picked.length}</span> of{" "}
        {MAX_TRADE_PLAYERS} picked
        {full ? " · a side holds at most 10 players" : ""}
      </p>
      <ul className="mt-2 border-y border-rule">
        {(team?.players ?? []).map(({ player, valued }) => {
          const checked = picked.includes(player.player_id);
          return (
            <li
              key={player.player_id}
              className="border-t border-rule first:border-t-0"
            >
              <label className="flex min-h-11 cursor-pointer items-center gap-3 py-1.5 hover:bg-well has-disabled:cursor-not-allowed has-disabled:text-ink-faint">
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={!checked && full}
                  onChange={() => onToggle(player.player_id)}
                  className="size-4 accent-ink"
                />
                <PositionSquare position={player.position} />
                <span className="min-w-0 flex-1">
                  <span className="font-semibold">{player.name}</span>{" "}
                  <span className="text-xs text-ink-muted">
                    {player.position} · {player.team ?? "FA"}
                  </span>
                </span>
                {valued ? (
                  <span className="font-mono text-sm">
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
  nameA,
  nameB,
  onRetry,
}: {
  state: EvaluationState;
  isCurrent: boolean;
  nameA: string;
  nameB: string;
  onRetry: () => void;
}) {
  switch (state.status) {
    case "idle":
      return (
        <p className="border-y border-rule py-6 text-sm text-ink-muted">
          Tick the players each team gives away, then evaluate. You’ll see the
          market verdict and how both teams’ best weekly lineups change.
        </p>
      );
    case "loading":
      return state.previous ? (
        <TradeOutcome
          trade={state.previous}
          nameA={nameA}
          nameB={nameB}
          stale
        />
      ) : (
        <p className="border-y border-rule py-6 text-sm text-ink-muted">
          Weighing the trade…
        </p>
      );
    case "failed":
      return isCurrent ? (
        <div className="border-y border-rule py-5">
          <p className="font-semibold text-ink">{state.problem.title}</p>
          <p className="mt-1 max-w-prose text-sm text-ink-muted">
            {state.problem.body}
          </p>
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
            <p className="mt-3 font-mono text-xs text-ink-faint">
              Error code {state.problem.code}
            </p>
          ) : null}
        </div>
      ) : null;
    case "done":
      return (
        <div className="space-y-3">
          {!isCurrent ? (
            <p className="border-l-2 border-signal py-1 pl-3 text-sm text-ink">
              Out of date: the trade has changed since this result. Evaluate
              again to update it.
            </p>
          ) : null}
          <TradeOutcome
            trade={state.trade}
            nameA={nameA}
            nameB={nameB}
            stale={!isCurrent}
          />
        </div>
      );
  }
}

function TradeOutcome({
  trade,
  nameA,
  nameB,
  stale,
}: {
  trade: LeagueTrade;
  nameA: string;
  nameB: string;
  stale: boolean;
}) {
  const scale = impactScale(trade.lineup_a, trade.lineup_b);
  return (
    <div className={`space-y-8 ${stale ? "opacity-55" : ""}`}>
      <div>
        <h2 className="font-display text-xl font-bold text-ink">
          Lineup impact
        </h2>
        <p className="mt-1 text-sm text-ink-muted">
          Each team’s best weekly lineup before and after, in projected points
          per week.
        </p>
        <div className="mt-4 grid gap-6 md:grid-cols-2">
          <LineupImpact
            impact={trade.lineup_a}
            teamName={nameA}
            scale={scale}
          />
          <LineupImpact
            impact={trade.lineup_b}
            teamName={nameB}
            scale={scale}
          />
        </div>
      </div>
      <div>
        <p className="mb-3 text-sm text-ink-muted">
          Market verdict: Team A is {nameA}, Team B is {nameB}.
        </p>
        <TradeResult evaluation={trade.market} stale={stale} />
      </div>
    </div>
  );
}
