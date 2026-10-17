"use client";

import { useId, useRef, useState, useSyncExternalStore } from "react";

import { USERNAME_INPUT_PATTERN } from "@/app/leagues/query";
import { clearStored, readStored, writeStored } from "@/lib/storage";

import { ACTION_CLASSES, TEXT_LINK_CLASSES } from "./styles";

/** Where the remembered Sleeper username lives in this browser's localStorage. */
export const USERNAME_STORAGE_KEY = "fantasy-magic:sleeper-username";

// The remembered username, read through useSyncExternalStore so server rendering and
// hydration both see "nothing remembered" (the server can't see localStorage) and the
// browser then re-renders with the stored value: no hydration mismatch, no effect.
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  window.addEventListener("storage", listener); // Another tab changed it.
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

function notifyListeners(): void {
  for (const listener of listeners) listener();
}

const readRemembered = () => readStored(USERNAME_STORAGE_KEY);
const rememberedOnServer = () => null;

/**
 * The Sleeper username field. A plain GET form to /leagues, so it works before (or
 * without) JavaScript: the browser submits `?username=…` and the server renders the list.
 *
 * With JavaScript, the username is remembered in this browser only (localStorage, never
 * sent to our server beyond the request itself): it is saved on submit, prefilled on the
 * next visit, and "Change" forgets it. When storage is blocked, nothing is remembered and
 * the form works the same.
 *
 * `username` is the one in the URL, which wins over the remembered one.
 */
export function UsernameForm({ username }: { username?: string }) {
  const id = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const remembered = useSyncExternalStore(
    subscribe,
    readRemembered,
    rememberedOnServer,
  );
  // null until the visitor types, so the field keeps following the URL/remembered name.
  const [draft, setDraft] = useState<string | null>(null);
  const value = draft ?? (username || remembered || "");

  function remember() {
    const name = value.trim();
    if (name !== "" && writeStored(USERNAME_STORAGE_KEY, name)) {
      notifyListeners();
    }
  }

  function forget() {
    clearStored(USERNAME_STORAGE_KEY);
    notifyListeners();
    setDraft("");
    inputRef.current?.focus();
  }

  return (
    <form
      method="get"
      action="/leagues"
      onSubmit={remember}
      className="w-full max-w-lg"
    >
      <label
        htmlFor={`${id}-username`}
        className="block text-sm font-semibold text-ink"
      >
        Sleeper username
      </label>
      <div className="mt-1.5 flex gap-2">
        <input
          ref={inputRef}
          id={`${id}-username`}
          name="username"
          type="text"
          value={value}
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
          className="h-11 min-w-0 flex-1 rounded-xs border border-rule-strong bg-card px-3 text-base text-ink placeholder:text-ink-faint"
        />
        <button type="submit" className={`${ACTION_CLASSES} shrink-0`}>
          Show leagues
        </button>
      </div>
      <p id={`${id}-hint`} className="mt-2 text-sm text-pretty text-ink-muted">
        {remembered ? (
          <>
            Remembered in this browser as{" "}
            <span className="font-semibold text-ink">{remembered}</span>. Not
            you?{" "}
            <button
              type="button"
              onClick={forget}
              className={`${TEXT_LINK_CLASSES} font-semibold`}
            >
              Change
            </button>
          </>
        ) : (
          "The username, not the display name. It’s remembered in this browser only."
        )}
      </p>
    </form>
  );
}
