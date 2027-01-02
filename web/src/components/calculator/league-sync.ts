"use client";

import { useEffect, useRef, useState } from "react";

import {
  analysisProblem,
  leaguesProblem,
  type Problem,
} from "@/components/league/league-problem";
import type {
  LeagueAnalysis,
  LeagueSummary,
  Team,
  UserLeagues,
} from "@/components/league/types";
import type { ApiClient } from "@/lib/api/client";
import { API_TIMEOUT_MS, readApi, type Outcome } from "@/lib/api/read-api";
import {
  forget,
  LEAGUE_STORAGE_KEY,
  remember,
  USERNAME_STORAGE_KEY,
  useRemembered,
} from "@/lib/remembered";

/** A Sleeper league the calculator is using, and which of its teams is the visitor's. */
export interface SyncedLeague {
  username: string;
  account: UserLeagues;
  analysis: LeagueAnalysis;
  /** Team A. */
  mine: Team;
}

/** What the sync area is asking for; the calculator works the same in all of them. */
type Step = "closed" | "username" | "league";

interface SyncState {
  step: Step;
  username: string;
  account: UserLeagues | null;
  league: SyncedLeague | null;
  problem: Problem | null;
}

export interface LeagueSync extends SyncState {
  busy: "leagues" | "league" | null;
  /** The username remembered in this browser, to prefill the form. */
  rememberedUsername: string | null;
  open: () => void;
  cancel: () => void;
  findLeagues: (username: string) => void;
  openLeague: (leagueId: string) => void;
  /** Reads the synced league again: rosters move with waivers and trades. */
  refresh: () => void;
  /** Tries again after a failed restore on page load. */
  retryRestore: (() => void) | null;
  disconnect: () => void;
}

const NO_TEAM: Problem = {
  title: "You don’t have a team in this league",
  body: "Sleeper lists the league under your username, but none of its rosters is yours. Pick another league.",
  action: null,
};

/** The user's leagues that can be synced. Dynasty leagues, for one, can't be valued. */
export function syncableLeagues(account: UserLeagues): LeagueSummary[] {
  return account.leagues.filter((league) => league.supported);
}

function fetchLeagues(
  client: ApiClient,
  username: string,
  signal: AbortSignal,
): Promise<Outcome<UserLeagues>> {
  return readApi("Sleeper leagues", () =>
    client.GET("/api/v1/sleeper/users/{username}/leagues", {
      params: { path: { username } },
      signal: withTimeout(signal),
    }),
  );
}

function fetchAnalysis(
  client: ApiClient,
  leagueId: string,
  signal: AbortSignal,
): Promise<Outcome<LeagueAnalysis>> {
  return readApi("League analysis", () =>
    client.GET("/api/v1/sleeper/leagues/{league_id}/analysis", {
      params: { path: { league_id: leagueId } },
      signal: withTimeout(signal),
    }),
  );
}

// AbortSignal.any is recent (Safari 17.4, Chrome 116); without it, just no timeout.
function withTimeout(signal: AbortSignal): AbortSignal {
  return typeof AbortSignal.any === "function"
    ? AbortSignal.any([signal, AbortSignal.timeout(API_TIMEOUT_MS)])
    : signal;
}

/** Puts an answered league together with its owner, or says why it can't be used. */
function synced(
  username: string,
  account: UserLeagues,
  outcome: Outcome<LeagueAnalysis>,
): { league: SyncedLeague } | { problem: Problem } {
  if (outcome.kind !== "ok") return { problem: analysisProblem(outcome) };
  const mine = outcome.data.teams.find(
    (team) => team.owner_id === account.user_id,
  );
  if (mine === undefined) return { problem: NO_TEAM };
  return { league: { username, account, analysis: outcome.data, mine } };
}

/**
 * Syncing a Sleeper league into the calculator: username → league → rosters.
 *
 * It runs in the browser instead of on the server so the trade being built survives it: no
 * navigation happens. The username and league are remembered in this browser only, and the
 * league is loaded again on the next visit until the visitor disconnects it.
 */
export function useLeagueSync(client: ApiClient): LeagueSync {
  const rememberedUsername = useRemembered(USERNAME_STORAGE_KEY);
  const rememberedLeague = useRemembered(LEAGUE_STORAGE_KEY);
  const [state, setState] = useState<SyncState>({
    step: "closed",
    username: "",
    account: null,
    league: null,
    problem: null,
  });
  const [request, setRequest] = useState<"leagues" | "league" | null>(null);
  const inFlight = useRef<AbortController | null>(null);

  // A remembered league that hasn't loaded yet. Derived, so a failed or cancelled restore
  // can't leave a "loading" flag behind.
  const restoring =
    rememberedUsername !== null &&
    rememberedLeague !== null &&
    state.league === null &&
    state.problem === null &&
    state.step === "closed";

  useEffect(() => {
    if (!restoring || rememberedUsername === null || rememberedLeague === null)
      return;
    const controller = new AbortController();
    void (async () => {
      const [leagues, analysis] = await Promise.all([
        fetchLeagues(client, rememberedUsername, controller.signal),
        fetchAnalysis(client, rememberedLeague, controller.signal),
      ]);
      if (controller.signal.aborted) return;
      setState((current) => ({
        ...current,
        username: rememberedUsername,
        ...(leagues.kind === "ok"
          ? {
              account: leagues.data,
              ...synced(rememberedUsername, leagues.data, analysis),
            }
          : { problem: leaguesProblem(leagues, rememberedUsername) }),
      }));
    })();
    return () => controller.abort();
  }, [client, restoring, rememberedUsername, rememberedLeague]);

  // Leaving the page cancels a lookup; Next keeps the page's state, so clear the flag too.
  useEffect(
    () => () => {
      inFlight.current?.abort();
      setRequest(null);
    },
    [],
  );

  function begin(kind: "leagues" | "league"): AbortSignal {
    inFlight.current?.abort();
    const controller = new AbortController();
    inFlight.current = controller;
    setRequest(kind);
    return controller.signal;
  }

  async function loadLeague(
    username: string,
    account: UserLeagues,
    leagueId: string,
  ) {
    const signal = begin("league");
    const outcome = await fetchAnalysis(client, leagueId, signal);
    if (signal.aborted) return;
    setRequest(null);
    const result = synced(username, account, outcome);
    if ("league" in result) {
      remember(LEAGUE_STORAGE_KEY, leagueId);
      setState((current) => ({
        ...current,
        step: "closed",
        problem: null,
        league: result.league,
      }));
    } else {
      // A league already on screen stays there: old rosters beat none.
      setState((current) => ({ ...current, problem: result.problem }));
    }
  }

  async function findLeagues(username: string) {
    const signal = begin("leagues");
    setState((current) => ({ ...current, problem: null }));
    const outcome = await fetchLeagues(client, username, signal);
    if (signal.aborted) return;
    setRequest(null);
    if (outcome.kind !== "ok") {
      setState((current) => ({
        ...current,
        problem: leaguesProblem(outcome, username),
      }));
      return;
    }
    const account = outcome.data;
    const usable = syncableLeagues(account);
    if (usable.length === 0) {
      setState((current) => ({
        ...current,
        problem: {
          title: `No league to sync for “${username}”`,
          body:
            account.leagues.length === 0
              ? `Sleeper has no NFL leagues for this username in ${account.season}.`
              : "Values cover the rest of this season, so only redraft and keeper leagues can be synced.",
          action: null,
        },
      }));
      return;
    }
    remember(USERNAME_STORAGE_KEY, username);
    setState((current) => ({ ...current, step: "league", username, account }));
    const [only] = usable;
    if (only !== undefined && usable.length === 1) {
      await loadLeague(username, account, only.league_id);
    }
  }

  return {
    ...state,
    busy: request ?? (restoring ? "league" : null),
    rememberedUsername,
    open: () =>
      setState((current) => ({ ...current, step: "username", problem: null })),
    cancel: () => {
      inFlight.current?.abort();
      setRequest(null);
      // Cancelling a restore means "don't sync", so it must not start again.
      if (state.league === null) forget(LEAGUE_STORAGE_KEY);
      setState((current) => ({ ...current, step: "closed", problem: null }));
    },
    findLeagues: (username) => void findLeagues(username),
    openLeague: (leagueId) => {
      if (state.account !== null) {
        void loadLeague(state.username, state.account, leagueId);
      }
    },
    refresh: () => {
      if (state.league !== null) {
        const { username, account, analysis } = state.league;
        void loadLeague(username, account, analysis.league.league_id);
      }
    },
    retryRestore:
      state.step === "closed" &&
      state.league === null &&
      state.problem !== null &&
      rememberedLeague !== null
        ? () => setState((current) => ({ ...current, problem: null }))
        : null,
    disconnect: () => {
      inFlight.current?.abort();
      setRequest(null);
      forget(LEAGUE_STORAGE_KEY);
      setState((current) => ({
        ...current,
        step: "closed",
        account: null,
        league: null,
        problem: null,
      }));
    },
  };
}
