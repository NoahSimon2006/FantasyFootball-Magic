"use client";

import { useEffect, useId, useMemo, useState } from "react";

import type { Team } from "@/components/league/types";
import { sharedTradeHref } from "@/components/league/trade-href";
import { YouTag } from "@/components/league/you-tag";
import { SwapIcon } from "@/components/shell/wordmark";
import { Callout } from "@/components/ui/callout";
import {
  ACTION_CLASSES,
  FIELD_CLASSES,
  QUIET_ACTION_CLASSES,
  TEXT_LINK_CLASSES,
} from "@/components/ui/styles";
import { browserApi, type ApiClient } from "@/lib/api/client";
import { describeFormat, type LeagueFormatParams } from "@/lib/league-format";

import { answerSentence, type Voice } from "./answer-words";
import { CopyLinkButton } from "./copy-link-button";
import { evaluateTrade } from "./evaluate-trade";
import { EvaluationProblemPanel } from "./evaluation-problem";
import {
  findOffRoster,
  marketFormat,
  ownerOf,
  partnerFromPicks,
  splitByRoster,
  type OffRoster,
} from "./league-rules";
import type { LinkedTrade, SyncedLeague } from "./league-sync";
import { LeagueTradeProblemPanel } from "./league-trade-problem";
import { useLiveAnswer, type AnswerRequest } from "./live-answer";
import { PlayerPicker } from "./player-picker";
import { ReplayBanner, ReplayOffer, type ReplayWeek } from "./replay-offer";
import { TeamComparison } from "./team-comparison";
import { TradeAnswerPanel } from "./trade-answer";
import { TradeDetails } from "./trade-details";
import {
  TEAM_NAME,
  type PlayerRef,
  type TeamNames,
  type TradePicks,
  type TradeSide,
} from "./trade-rules";

const EMPTY_PICKS: TradePicks = { a: [], b: [] };

/** Players in a shared link, by id: what each team gives. */
export interface SharedTrade {
  give: readonly string[];
  get: readonly string[];
}

const LIST = new Intl.ListFormat("en-US", {
  style: "long",
  type: "conjunction",
});

/**
 * The trade calculator: two boxes with what each side gives, an arrow that swings towards
 * whoever is winning, and a button for the full answer.
 *
 * It needs no account. With a league synced (`league`), Team A is the visitor's roster and
 * Team B is whichever league mate they pick, from the menu or by adding one of that team's
 * players. The two are then compared side by side.
 *
 * The arrow and the full answer come from one request that runs again on every change, so
 * they can't disagree. The button only opens the details; it stays open while the trade is
 * edited, which is how you find out what one more player would do.
 */
export function TradeCalculator({
  format: pickedFormat,
  league = null,
  shared = null,
  onRefreshLeague,
  onSync,
  client = browserApi,
}: {
  /** The format from the picker. A synced league's own format replaces it. */
  format: LeagueFormatParams;
  league?: SyncedLeague | null;
  /** A trade from a shared link, loaded once. */
  shared?: SharedTrade | null;
  onRefreshLeague?: () => void;
  /** Starts syncing a league, offered where the missing roster matters. */
  onSync?: () => void;
  /** The API client; tests pass one with a fake fetch. */
  client?: ApiClient;
}) {
  const [picks, setPicks] = useState<TradePicks>(EMPTY_PICKS);
  const [partnerId, setPartnerId] = useState<number | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [replay, setReplay] = useState<ReplayWeek | null>(null);
  const [link, setLink] = useState<"loading" | "failed" | null>(
    shared === null ? null : "loading",
  );
  const detailsId = useId();

  // Syncing, switching, refreshing and disconnecting all hand over a new `league`. The
  // players already picked stay; who Team B is gets worked out again (adjusting state while
  // rendering is React's way to do this without showing a frame of the wrong team).
  const [seenLeague, setSeenLeague] = useState<SyncedLeague | null>(null);
  if (league !== seenLeague) {
    setSeenLeague(league);
    setNotice(null);
    const fromLink = league?.prefill ?? null;
    const sameLeague =
      league !== null &&
      seenLeague?.analysis.league.league_id ===
        league.analysis.league.league_id;
    const stillThere = league?.analysis.teams.some(
      (team) =>
        team.roster_id === partnerId &&
        team.roster_id !== league.mine.roster_id,
    );
    if (league !== null && fromLink !== null) {
      const filled = fillFromLink(league, fromLink);
      setPicks(filled.picks);
      setPartnerId(filled.partnerId);
      setNotice(filled.notice);
    } else if (!(sameLeague && stillThere)) {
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
  const voice: Voice = { names, yours: league?.yours ?? false };
  const format = useMemo(
    () =>
      league === null
        ? pickedFormat
        : marketFormat(league.analysis.league.league_format),
    [league, pickedFormat],
  );
  const replaying = league === null ? replay : null;

  const offRoster =
    mine !== null && partner !== null
      ? findOffRoster(picks, mine, partner)
      : null;
  const hasPicks = picks.a.length + picks.b.length > 0;

  // Memoized because a new object means a new request (see useLiveAnswer).
  const isReplay = replaying !== null;
  const request = useMemo<AnswerRequest | null>(() => {
    const other = league?.analysis.teams.find((t) => t.roster_id === partnerId);
    if (
      league !== null &&
      other !== undefined &&
      picks.a.length + picks.b.length > 0 &&
      findOffRoster(picks, league.mine, other) === null
    ) {
      // Asked even with one side empty: the team comparison shows what a player leaving or
      // arriving does to the ranks.
      return {
        kind: "league",
        leagueId: league.analysis.league.league_id,
        a: league.mine.roster_id,
        b: other.roster_id,
        give: picks.a.map((player) => player.player_id),
        get: picks.b.map((player) => player.player_id),
      };
    }
    if (picks.a.length === 0 || picks.b.length === 0) return null;
    return {
      kind: "market",
      picks,
      format,
      replay: isReplay,
    };
  }, [league, partnerId, picks, format, isReplay]);
  const { outcome, previous, retry } = useLiveAnswer(client, request);
  const shown = outcome === null ? previous : outcome.ok ? outcome : null;
  const stale = outcome === null;

  const missing = (["a", "b"] as const).filter(
    (side) => picks[side].length === 0,
  );
  const ready = missing.length === 0;
  const answer = ready ? (shown?.evaluation.answer ?? null) : null;
  const failed = outcome !== null && !outcome.ok ? outcome : null;

  // A shared link carries ids only. Evaluating the trade is what names its players.
  useEffect(() => {
    if (link !== "loading" || shared === null) return;
    const controller = new AbortController();
    const unnamed = (ids: readonly string[]): PlayerRef[] =>
      ids.map((id) => ({ player_id: id, name: id, position: "", team: null }));
    void evaluateTrade(
      client,
      { a: unnamed(shared.give), b: unnamed(shared.get) },
      format,
      controller.signal,
    ).then((result) => {
      if (controller.signal.aborted) return;
      if (result.ok) {
        const loaded = {
          a: result.evaluation.side_b.players.map(toRef),
          b: result.evaluation.side_a.players.map(toRef),
        };
        // Someone who started building before the link loaded keeps what they built.
        setPicks((current) =>
          current.a.length + current.b.length > 0 ? current : loaded,
        );
      }
      setLink(result.ok ? null : "failed");
    });
    return () => controller.abort();
  }, [client, link, shared, format]);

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
    setPicks(EMPTY_PICKS);
    setNotice(null);
    setOpen(false);
    setLink(null);
  }

  let hint: string;
  if (ready) hint = `Values for ${describeFormat(format)}.`;
  else if (league !== null && partner === null && picks.b.length === 0) {
    hint =
      "Pick the other team, or add one of their players and we’ll find the team.";
  } else if (missing.length === 2) {
    hint = "Add a player to each side to see who’s winning.";
  } else {
    hint = `Add a player to ${names[missing[0] ?? "a"]} to see who’s winning.`;
  }

  function rosterLabel(player: PlayerRef): string | null {
    if (league === null) return null;
    return ownerOf(player.player_id, teams)?.manager ?? "Not on a roster";
  }

  return (
    <div className="space-y-6">
      {mine !== null && partner !== null ? (
        <TeamComparison
          teams={teams}
          a={mine}
          b={partner}
          yours={voice.yours}
          impactA={shown?.impacts?.a}
          impactB={shown?.impacts?.b}
        />
      ) : null}

      <div className="relative grid gap-4 md:grid-cols-2">
        {(["a", "b"] as const).map((side) => (
          <PlayerPicker
            key={side}
            side={side}
            picks={picks}
            names={names}
            badge={side === "a" && voice.yours ? <YouTag /> : undefined}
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
            roster={(side === "a" ? mine : partner)?.players.map(({ player }) =>
              toRef(player),
            )}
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
        {link === "failed" ? (
          <Callout>
            The trade in this link couldn’t be loaded. You can still build it
            below.
          </Callout>
        ) : null}
      </div>
      {offRoster !== null ? <OffRosterNote offRoster={offRoster} /> : null}

      {replaying !== null ? (
        <ReplayBanner week={replaying} onStop={() => setReplay(null)} />
      ) : null}

      {failed !== null ? (
        failed.kind === "market" ? (
          <EvaluationProblemPanel
            problem={failed.problem}
            picks={picks}
            onRetry={retry}
          />
        ) : (
          <LeagueTradeProblemPanel
            problem={failed.problem}
            onRetry={retry}
            onRefreshLeague={onRefreshLeague}
          />
        )
      ) : (
        <TradeAnswerPanel
          evaluation={answer === null ? null : (shown?.evaluation ?? null)}
          voice={voice}
          stale={stale}
          emptyText={ready || link === "loading" ? null : hint}
          actions={
            <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-4">
              <div className="min-w-0">
                <p className="font-semibold text-ink">
                  {league === null
                    ? "See what’s behind this answer"
                    : voice.yours
                      ? "See how this trade affects your roster"
                      : `See how this trade affects ${names.a}’s roster`}
                </p>
                {ready ? (
                  <p className="mt-0.5 text-sm text-ink-muted">{hint}</p>
                ) : null}
              </div>
              <div className="flex w-full flex-wrap items-center gap-y-3 sm:w-auto">
                {hasPicks ? (
                  <button
                    type="button"
                    onClick={clear}
                    className={QUIET_ACTION_CLASSES}
                  >
                    Clear trade
                  </button>
                ) : null}
                {ready ? (
                  <CopyLinkButton
                    path={sharedTradeHref(
                      format,
                      picks.a.map((player) => player.player_id),
                      picks.b.map((player) => player.player_id),
                    )}
                  />
                ) : null}
                <button
                  type="button"
                  onClick={() => setOpen((current) => !current)}
                  disabled={!ready}
                  aria-expanded={open && ready}
                  aria-controls={detailsId}
                  className={`${ACTION_CLASSES} w-full sm:ml-2 sm:w-auto`}
                >
                  {open && ready ? "Hide evaluation" : "Evaluate trade"}
                </button>
              </div>
            </div>
          }
        />
      )}

      {replaying === null &&
      league === null &&
      answer?.backup_reason === "week_not_covered" ? (
        <ReplayOffer client={client} onStart={setReplay} />
      ) : null}

      <div id={detailsId}>
        {open && shown !== null && answer !== null ? (
          <TradeDetails
            answered={shown}
            answer={answer}
            voice={voice}
            stale={stale}
            syncOffer={
              league === null && onSync !== undefined ? (
                <p className="mt-3 text-ink-muted">
                  <button
                    type="button"
                    onClick={onSync}
                    className={TEXT_LINK_CLASSES}
                  >
                    Sync your Sleeper league
                  </button>{" "}
                  to see what it does to your starting lineup.
                </p>
              ) : undefined
            }
          />
        ) : null}
      </div>

      <p role="status" className="sr-only">
        {answer !== null && !stale ? answerSentence(answer, voice) : ""}
      </p>
    </div>
  );
}

function toRef({ player_id, name, position, team }: PlayerRef): PlayerRef {
  return { player_id, name, position, team };
}

/** The trade a league link describes, without anyone who has changed teams since. */
function fillFromLink(
  league: SyncedLeague,
  link: LinkedTrade,
): { picks: TradePicks; partnerId: number | null; notice: string | null } {
  const partner =
    league.analysis.teams.find(
      (team) =>
        team.roster_id === link.b && team.roster_id !== league.mine.roster_id,
    ) ?? null;
  const pick = (ids: readonly string[], team: Team | null): PlayerRef[] =>
    team === null
      ? []
      : ids.flatMap((id) => {
          const row = team.players.find(
            ({ player }) => player.player_id === id,
          );
          return row === undefined ? [] : [toRef(row.player)];
        });
  const picks = {
    a: pick(link.give, league.mine),
    b: pick(link.get, partner),
  };
  const lost =
    link.give.length + link.get.length - picks.a.length - picks.b.length;
  return {
    picks,
    partnerId: partner?.roster_id ?? null,
    notice:
      lost > 0
        ? `${lost === 1 ? "A player" : `${lost} players`} in this link changed teams since it was made, so the trade here is missing them.`
        : null,
  };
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
      {player.name} isn’t on {team.manager}’s roster, so this answer is about
      value only. Lineup changes need everyone on the team giving them away.
    </Callout>
  );
}
