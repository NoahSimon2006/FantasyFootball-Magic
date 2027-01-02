"use client";

import { useEffect, useState } from "react";

import {
  evaluateLeagueTrade,
  type LeagueTradeProblem,
  type LeagueTradeSelection,
} from "@/components/league/evaluate-league-trade";
import type { LineupImpactOut } from "@/components/league/types";
import type { ApiClient } from "@/lib/api/client";
import type { LeagueFormatParams } from "@/lib/league-format";

import {
  evaluateTrade,
  type EvaluationProblem,
  type TradeEvaluation,
} from "./evaluate-trade";
import type { TradePicks } from "./trade-rules";

/** What to ask about the trade on screen. A new object means "ask again", so memoize it. */
export type AnswerRequest =
  | ({ kind: "league"; leagueId: string } & LeagueTradeSelection)
  | {
      kind: "market";
      picks: TradePicks;
      format: LeagueFormatParams;
      replay: boolean;
    };

export interface Answered {
  ok: true;
  evaluation: TradeEvaluation;
  /** What the trade does to each roster; null without a league. */
  impacts: { a: LineupImpactOut; b: LineupImpactOut } | null;
}

export type LiveProblem =
  | { kind: "market"; problem: EvaluationProblem }
  | { kind: "league"; problem: LeagueTradeProblem };

export type LiveOutcome = Answered | ({ ok: false } & LiveProblem);

async function ask(
  client: ApiClient,
  request: AnswerRequest,
  signal: AbortSignal,
): Promise<LiveOutcome> {
  if (request.kind === "league") {
    const outcome = await evaluateLeagueTrade(
      client,
      request.leagueId,
      request,
      signal,
    );
    return outcome.ok
      ? {
          ok: true,
          evaluation: outcome.trade.market,
          impacts: { a: outcome.trade.lineup_a, b: outcome.trade.lineup_b },
        }
      : { ok: false, kind: "league", problem: outcome.problem };
  }
  const outcome = await evaluateTrade(
    client,
    request.picks,
    request.format,
    signal,
    request.replay,
  );
  return outcome.ok
    ? { ok: true, evaluation: outcome.evaluation, impacts: null }
    : { ok: false, kind: "market", problem: outcome.problem };
}

/** Whether an older answer is still about the same teams, so it can stay up while loading. */
function sameTeams(a: AnswerRequest, b: AnswerRequest): boolean {
  if (a.kind === "league") {
    return (
      b.kind === "league" &&
      a.leagueId === b.leagueId &&
      a.a === b.a &&
      a.b === b.b
    );
  }
  return b.kind === "market" && a.replay === b.replay;
}

/**
 * The answer to the trade on screen, asked again on every change. There is no debounce:
 * players are added one click at a time, and each change cancels the request before it.
 */
export function useLiveAnswer(
  client: ApiClient,
  request: AnswerRequest | null,
): {
  /** The answer to `request`; null while it loads or when there is nothing to ask. */
  outcome: LiveOutcome | null;
  /** The last good answer about the same teams, shown dimmed while the next one loads. */
  previous: Answered | null;
  retry: () => void;
} {
  const [settled, setSettled] = useState<{
    request: AnswerRequest;
    outcome: LiveOutcome;
  } | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (request === null) return;
    const controller = new AbortController();
    void ask(client, request, controller.signal).then((outcome) => {
      if (!controller.signal.aborted) setSettled({ request, outcome });
    });
    return () => controller.abort();
  }, [client, request, attempt]);

  const usable =
    settled !== null && request !== null && sameTeams(settled.request, request);

  return {
    outcome: settled?.request === request ? (settled?.outcome ?? null) : null,
    previous: usable && settled.outcome.ok ? settled.outcome : null,
    retry: () => {
      setSettled(null);
      setAttempt((count) => count + 1);
    },
  };
}
