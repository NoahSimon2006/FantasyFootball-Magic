"use client";

import { useEffect, useState } from "react";

import {
  evaluateLeagueTrade,
  type LeagueTradeOutcome,
  type LeagueTradeSelection,
} from "@/components/league/evaluate-league-trade";
import type { ApiClient } from "@/lib/api/client";

/** A league trade to preview. A new object means "ask again", so callers memoize it. */
export interface PreviewRequest extends LeagueTradeSelection {
  leagueId: string;
}

/**
 * What the trade being built does to both lineups, kept up to date as players come and go.
 *
 * Unlike the verdict, this runs by itself: it answers "what does this do to my team?" while
 * the trade is still half built, and a lineup changing per player is the point, where a
 * verdict flipping per player would only mislead. Every change cancels the request before it.
 */
export function useLineupPreview(
  client: ApiClient,
  request: PreviewRequest | null,
): {
  /** The answer for `request`; null while it is loading or when there is no request. */
  outcome: LeagueTradeOutcome | null;
  /** The last good answer for the same two teams, to hold the space while loading. */
  previous: LeagueTradeOutcome | null;
  retry: () => void;
} {
  const [answer, setAnswer] = useState<{
    request: PreviewRequest;
    outcome: LeagueTradeOutcome;
  } | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (request === null) return;
    const controller = new AbortController();
    void evaluateLeagueTrade(
      client,
      request.leagueId,
      request,
      controller.signal,
    ).then((outcome) => {
      if (!controller.signal.aborted) setAnswer({ request, outcome });
    });
    return () => controller.abort();
  }, [client, request, attempt]);

  const sameTeams =
    answer !== null &&
    request !== null &&
    answer.request.leagueId === request.leagueId &&
    answer.request.a === request.a &&
    answer.request.b === request.b;

  return {
    outcome: answer?.request === request ? (answer?.outcome ?? null) : null,
    previous: sameTeams && answer.outcome.ok ? answer.outcome : null,
    retry: () => {
      setAnswer(null);
      setAttempt((count) => count + 1);
    },
  };
}
