"use client";

import { useEffect, useRef, useState } from "react";

import {
  analysisProblem,
  leaguesProblem,
  type Problem,
} from "@/components/league/league-problem";
import type { TradeQuery } from "@/components/league/trade-href";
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

/** The trade a league link asks for, seen from Team A. */
export interface LinkedTrade {
  b: number | undefined;
  give: readonly string[];
  get: readonly string[];
}

/** A Sleeper league the calculator is using, and which of its teams is Team A. */
export interface SyncedLeague {
  username: string;
  /** Null when a link opened the league and no username is remembered here. */
  account: UserLeagues | null;
  analysis: LeagueAnalysis;
  /** Team A. */
  mine: Team;
  /** Whether that is the visitor's own team. A link can open someone else's. */
  yours: boolean;
  /** The trade from the link that opened this league, to fill in once. */
  prefill: LinkedTrade | null;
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

/**
 * Puts an answered league together with its Team A, or says why it can't be used. Team A is
 * the visitor's team, unless `link` is about a trade they aren't part of.
 */
function synced(
  username: string,
  account: UserLeagues | null,
  outcome: Outcome<LeagueAnalysis>,
  link: TradeQuery | null = null,
): { league: SyncedLeague } | { problem: Problem } {
  if (outcome.kind !== "ok") return { problem: analysisProblem(outcome) };
  const analysis = outcome.data;
  const own =
    account === null
      ? undefined
      : analysis.teams.find((team) => team.owner_id === account.user_id);
  if (link === null) {
    return own === undefined
      ? { problem: NO_TEAM }
      : {
          league: {
            username,
            account,
            analysis,
            mine: own,
            yours: true,
            prefill: null,
          },
        };
  }

  const { a, b, give, get } = link;
  if (own !== undefined && own.roster_id === b) {
    // The visitor is on the link's other side. Their team always goes on the left.
    return {
      league: {
        username,
        account,
        analysis,
        mine: own,
        yours: true,
        prefill: { b: a, give: get, get: give },
      },
    };
  }
  const mine =
    analysis.teams.find((team) => team.roster_id === a) ??
    own ??
    analysis.teams[0];
  if (mine === undefined) return { problem: NO_TEAM };
  return {
    league: {
      username,
      account,
      analysis,
      mine,
      yours: mine === own,
      prefill: { b, give, get },
    },
  };
}

/**
 * Syncing a Sleeper league into the calculator: username → league → rosters.
 *
 * It runs in the browser instead of on the server so the trade being built survives it: no
 * navigation happens. The username and league are remembered in this browser only, and the
 * league is loaded again on the next visit until the visitor disconnects it.
 *
 * `link` is the trade in the page's URL. One that names a league opens that league instead of
 * the remembered one. One with players only opens without any league: its players are on
 * nobody's roster in particular.
 */
export function useLeagueSync(
  client: ApiClient,
  link: TradeQuery | null = null,
): LeagueSync {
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
  // Until the visitor disconnects or syncs something else, the link decides what loads.
  const [followsLink, setFollowsLink] = useState(link !== null);
  const openLink = followsLink && link?.league !== undefined ? link : null;
  const leagueToOpen = followsLink
    ? (link?.league ?? null)
    : rememberedUsername !== null
      ? rememberedLeague
      : null;

  // A league to open that hasn't loaded yet. Derived, so a failed or cancelled restore
  // can't leave a "loading" flag behind.
  const restoring =
    leagueToOpen !== null &&
    state.league === null &&
    state.problem === null &&
    state.step === "closed";

  useEffect(() => {
    if (!restoring || leagueToOpen === null) return;
    const controller = new AbortController();
    void (async () => {
      const [leagues, analysis] = await Promise.all([
        rememberedUsername === null
          ? null
          : fetchLeagues(client, rememberedUsername, controller.signal),
        fetchAnalysis(client, leagueToOpen, controller.signal),
      ]);
      if (controller.signal.aborted) return;
      const username = rememberedUsername ?? "";
      // A link works without knowing whose browser this is; a remembered league doesn't.
      if (openLink === null && leagues !== null && leagues.kind !== "ok") {
        setState((current) => ({
          ...current,
          username,
          problem: leaguesProblem(leagues, username),
        }));
        return;
      }
      const account = leagues?.kind === "ok" ? leagues.data : null;
      const result = synced(username, account, analysis, openLink);
      if ("league" in result && result.league.yours) {
        remember(LEAGUE_STORAGE_KEY, leagueToOpen);
      }
      setState((current) => ({ ...current, username, account, ...result }));
    })();
    return () => controller.abort();
  }, [client, restoring, rememberedUsername, leagueToOpen, openLink]);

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
    account: UserLeagues | null,
    leagueId: string,
    teamA: TradeQuery | null = null,
  ) {
    const signal = begin("league");
    const outcome = await fetchAnalysis(client, leagueId, signal);
    if (signal.aborted) return;
    setRequest(null);
    const result = synced(username, account, outcome, teamA);
    if ("league" in result) {
      if (result.league.yours) remember(LEAGUE_STORAGE_KEY, leagueId);
      setState((current) => ({
        ...current,
        step: "closed",
        problem: null,
        // The link's trade was filled in when the league opened; since then it's been edited.
        league: { ...result.league, prefill: null },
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
      if (state.league === null) {
        forget(LEAGUE_STORAGE_KEY);
        setFollowsLink(false);
      }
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
        const { username, account, analysis, mine, yours } = state.league;
        void loadLeague(
          username,
          account,
          analysis.league.league_id,
          yours ? null : { a: mine.roster_id, give: [], get: [] },
        );
      }
    },
    retryRestore:
      state.step === "closed" &&
      state.league === null &&
      state.problem !== null &&
      leagueToOpen !== null
        ? () => setState((current) => ({ ...current, problem: null }))
        : null,
    disconnect: () => {
      inFlight.current?.abort();
      setRequest(null);
      setFollowsLink(false);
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
