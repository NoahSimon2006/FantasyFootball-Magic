"use client";

import { useId, useRef, type ReactNode } from "react";

import { PositionBadge } from "@/components/ui/position-badge";
import { PANEL_CLASSES } from "@/components/ui/styles";
import { browserApi, type ApiClient } from "@/lib/api/client";

import { PlayerSearch } from "./player-search";
import { TeamBadge } from "./team-badge";
import {
  MAX_PLAYERS_PER_SIDE,
  pickRejection,
  sideOf,
  TEAM_NAME,
  type PlayerRef,
  type TeamNames,
  type TradePicks,
  type TradeSide,
} from "./trade-rules";

export interface PlayerPickerProps {
  side: TradeSide;
  /** Both sides of the trade: a player can't be added twice or to both sides. */
  picks: TradePicks;
  /** What the teams are called; the managers' names once a league is synced. */
  names?: TeamNames;
  /** Replaces the plain team name in the heading row: the menu that picks Team B. */
  teamMenu?: ReactNode;
  /** Marks the visitor's own team. */
  badge?: ReactNode;
  onAdd: (player: PlayerRef) => void;
  onRemove: (playerId: string) => void;
  /** A reason to refuse `player` that only the synced league knows, or null. */
  refuse?: (player: PlayerRef) => string | null;
  /** See PlayerSearch. */
  roster?: readonly PlayerRef[];
  rosterLabel?: (player: PlayerRef) => string | null;
  /** The API client; tests pass one with a fake fetch. */
  client?: ApiClient;
}

/** One side of the trade: the players this team gives away, with a search to add players. */
export function PlayerPicker({
  side,
  picks,
  names = TEAM_NAME,
  teamMenu,
  badge,
  onAdd,
  onRemove,
  refuse,
  roster,
  rosterLabel,
  client = browserApi,
}: PlayerPickerProps) {
  const headingId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const team = names[side];
  const players = picks[side];
  const full = players.length >= MAX_PLAYERS_PER_SIDE;

  function handlePick(player: PlayerRef): string | null {
    const refusal =
      pickRejection(player, side, picks, names) ?? refuse?.(player) ?? null;
    if (refusal === null) onAdd(player);
    return refusal;
  }

  function tagFor(player: PlayerRef): string | null {
    const current = sideOf(player.player_id, picks);
    if (current === null) return null;
    return current === side ? "Added" : `On ${names[current]}`;
  }

  return (
    <section
      aria-labelledby={headingId}
      className={`${PANEL_CLASSES} p-4 sm:p-6`}
    >
      <div className="flex items-center justify-between gap-3">
        {teamMenu !== undefined ? (
          <div className="flex min-w-0 flex-1 items-center gap-2.5 text-xl font-semibold text-ink">
            <h2 id={headingId} className="sr-only">
              {team} gives
            </h2>
            {teamMenu}
            <span aria-hidden="true">gives</span>
          </div>
        ) : (
          <h2
            id={headingId}
            className="flex min-h-11 min-w-0 flex-wrap items-center gap-x-2.5 text-xl font-semibold text-ink"
          >
            {names[side] === TEAM_NAME[side] ? <TeamBadge side={side} /> : null}
            <span className="min-w-0 wrap-anywhere">{team} gives</span>
            {badge}
          </h2>
        )}
        <p className="text-sm whitespace-nowrap text-ink-muted">
          {players.length} of {MAX_PLAYERS_PER_SIDE}
        </p>
      </div>

      <div className="mt-4">
        <PlayerSearch
          label={`Add a player to ${team}`}
          client={client}
          onPick={handlePick}
          tagFor={tagFor}
          roster={roster}
          rosterLabel={rosterLabel}
          unavailableReason={
            full
              ? `${team}'s side is full: a side can hold at most ${MAX_PLAYERS_PER_SIDE} players. Remove one to add another.`
              : null
          }
          inputRef={inputRef}
        />
      </div>

      {players.length === 0 ? (
        <p className="mt-1 rounded-control border border-dashed border-rule-strong px-4 py-6 text-center text-sm text-ink-muted">
          No players yet. Search above to add who {team} gives away.
        </p>
      ) : (
        <ul aria-label={`${team} gives`} className="mt-1 divide-y divide-rule">
          {players.map((player) => (
            <li key={player.player_id} className="flex items-center gap-3 py-2">
              <PositionBadge position={player.position} />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold text-ink">
                  {player.name}
                </span>
                <span className="block text-xs text-ink-muted">
                  {player.team ?? "Free agent"}
                </span>
              </span>
              <button
                type="button"
                aria-label={`Remove ${player.name} from ${team}`}
                onClick={() => {
                  onRemove(player.player_id);
                  // The button is about to disappear; keep keyboard focus in this side.
                  inputRef.current?.focus();
                }}
                className="grid size-10 place-items-center rounded-control text-ink-muted transition-colors duration-150 hover:bg-well hover:text-ink"
              >
                <svg viewBox="0 0 16 16" aria-hidden="true" className="size-4">
                  <path
                    fill="none"
                    stroke="currentColor"
                    strokeLinecap="round"
                    strokeWidth="2"
                    d="m4 4 8 8m0-8-8 8"
                  />
                </svg>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
