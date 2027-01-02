"use client";

import { useId, useState, type ReactNode } from "react";

import { USERNAME_INPUT_PATTERN } from "@/app/leagues/query";
import { Spinner } from "@/components/ui/spinner";
import {
  ACTION_CLASSES,
  FIELD_CLASSES,
  LABEL_CLASSES,
  PANEL_CLASSES,
  QUIET_ACTION_CLASSES,
} from "@/components/ui/styles";
import { describeFormat } from "@/lib/league-format";

import { syncableLeagues, type LeagueSync } from "./league-sync";

/**
 * Where the calculator's setup lives. Without a league: the format picker (`children`) and a
 * way to sync one. With a league: its name, its format, and the controls to switch, refresh
 * or disconnect. Syncing is always optional, so nothing here blocks the trade below it.
 */
export function LeagueSyncBar({
  sync,
  children,
}: {
  sync: LeagueSync;
  children: ReactNode;
}) {
  const { league, step, busy, problem } = sync;

  return (
    <section
      aria-label="League"
      className={`${PANEL_CLASSES} space-y-5 p-4 sm:p-6`}
    >
      {league !== null && step === "closed" ? (
        <SyncedRow sync={sync} />
      ) : (
        <>
          <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
            {children}
            {step === "closed" && busy === null ? (
              <button
                type="button"
                onClick={sync.open}
                className={`${QUIET_ACTION_CLASSES} border border-rule-strong`}
              >
                Sync a Sleeper league
              </button>
            ) : null}
          </div>
          {step === "closed" && busy !== null ? (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <Busy>Loading your league…</Busy>
              <button
                type="button"
                onClick={sync.cancel}
                className={QUIET_ACTION_CLASSES}
              >
                Cancel
              </button>
            </div>
          ) : null}
          {step === "username" ? <UsernameStep sync={sync} /> : null}
          {step === "league" ? <LeagueStep sync={sync} /> : null}
        </>
      )}

      {problem !== null ? (
        <div role="alert" className="text-sm">
          <p className="font-semibold text-ink">{problem.title}</p>
          <p className="mt-1 max-w-prose text-pretty text-ink-muted">
            {problem.body}
          </p>
          {sync.retryRestore !== null ? (
            <button
              type="button"
              onClick={sync.retryRestore}
              className={`${ACTION_CLASSES} mt-3`}
            >
              Retry
            </button>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

function Busy({ children }: { children: ReactNode }) {
  return (
    <p
      role="status"
      className="flex h-11 items-center gap-2.5 text-sm text-ink-muted"
    >
      <Spinner />
      {children}
    </p>
  );
}

function UsernameStep({ sync }: { sync: LeagueSync }) {
  const id = useId();
  const [draft, setDraft] = useState(sync.rememberedUsername ?? "");
  const searching = sync.busy === "leagues";

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        const username = draft.trim();
        if (username !== "") sync.findLeagues(username);
      }}
    >
      <label htmlFor={id} className={`${LABEL_CLASSES} mb-1.5 block`}>
        Sleeper username
      </label>
      <div className="flex flex-wrap gap-2">
        <input
          id={id}
          type="text"
          // The visitor just asked for this field, so focus goes where they're looking.
          autoFocus
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          required
          maxLength={40}
          pattern={USERNAME_INPUT_PATTERN}
          title="Letters, numbers and underscores only"
          autoComplete="off"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          aria-describedby={`${id}-hint`}
          className={`${FIELD_CLASSES} max-w-72 min-w-0 flex-1 basis-48`}
        />
        <button type="submit" className={ACTION_CLASSES}>
          {searching ? (
            <>
              <Spinner />
              Looking…
            </>
          ) : (
            "Find leagues"
          )}
        </button>
        <button
          type="button"
          onClick={sync.cancel}
          className={QUIET_ACTION_CLASSES}
        >
          Cancel
        </button>
      </div>
      <p id={`${id}-hint`} className="mt-2 text-sm text-pretty text-ink-muted">
        Your team goes on the left. The username is remembered in this browser
        only.
      </p>
    </form>
  );
}

function LeagueStep({ sync }: { sync: LeagueSync }) {
  const leagues = sync.account === null ? [] : syncableLeagues(sync.account);
  if (sync.busy === "league") {
    return (
      <div className="flex flex-wrap items-center gap-x-3">
        <Busy>Loading rosters…</Busy>
        <button
          type="button"
          onClick={sync.cancel}
          className={QUIET_ACTION_CLASSES}
        >
          Cancel
        </button>
      </div>
    );
  }
  return (
    <div>
      <p className={LABEL_CLASSES}>Which league is the trade in?</p>
      <ul className="mt-2 flex flex-wrap gap-2">
        {leagues.map((league) => (
          <li key={league.league_id} className="max-w-full">
            <button
              type="button"
              onClick={() => sync.openLeague(league.league_id)}
              className="min-h-11 rounded-control border border-rule-strong px-4 py-2 text-left text-sm transition-colors duration-150 hover:bg-well"
            >
              <span className="block font-semibold wrap-anywhere text-ink">
                {league.name}
              </span>
              <span className="block text-ink-muted">
                {describeFormat(league.league_format)}
              </span>
            </button>
          </li>
        ))}
      </ul>
      <button
        type="button"
        onClick={sync.cancel}
        className={`${QUIET_ACTION_CLASSES} mt-2 -ml-4`}
      >
        Cancel
      </button>
    </div>
  );
}

function SyncedRow({ sync }: { sync: LeagueSync }) {
  const id = useId();
  if (sync.league === null) return null;
  const { league } = sync.league.analysis;
  const { account } = sync.league;
  const leagues = account === null ? [] : syncableLeagues(account);
  const switchable = leagues.some((o) => o.league_id === league.league_id);
  const busy = sync.busy !== null;

  return (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
      <div className="min-w-0 flex-1 basis-56">
        {leagues.length > 1 && switchable ? (
          <>
            <label htmlFor={id} className="sr-only">
              League
            </label>
            <select
              id={id}
              value={league.league_id}
              disabled={busy}
              onChange={(event) => sync.openLeague(event.target.value)}
              className={`${FIELD_CLASSES} max-w-80 font-semibold`}
            >
              {leagues.map((option) => (
                <option key={option.league_id} value={option.league_id}>
                  {option.name}
                </option>
              ))}
            </select>
          </>
        ) : (
          <p className="font-semibold wrap-anywhere text-ink">{league.name}</p>
        )}
        <p className="mt-1 text-sm text-ink-muted">
          {describeFormat(league.league_format)}
        </p>
      </div>
      <div className="-ml-4 flex flex-wrap items-center sm:ml-0">
        <button
          type="button"
          onClick={sync.refresh}
          className={QUIET_ACTION_CLASSES}
        >
          {busy ? (
            <>
              <Spinner />
              <span className="ml-2">Loading…</span>
            </>
          ) : (
            "Refresh rosters"
          )}
        </button>
        <button
          type="button"
          onClick={sync.disconnect}
          className={QUIET_ACTION_CLASSES}
        >
          Disconnect
        </button>
      </div>
    </div>
  );
}
