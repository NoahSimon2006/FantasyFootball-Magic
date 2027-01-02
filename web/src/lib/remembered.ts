"use client";

import { useSyncExternalStore } from "react";

import { clearStored, readStored, writeStored } from "./storage";

// A value kept in this browser's localStorage, read through useSyncExternalStore so server
// rendering and hydration both see "nothing remembered" (the server can't see localStorage)
// and the browser then re-renders with the stored value: no hydration mismatch, no effect.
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

const rememberedOnServer = () => null;

/** The value remembered under `key`, or null. Follows remember(), forget() and other tabs. */
export function useRemembered(key: string): string | null {
  return useSyncExternalStore(
    subscribe,
    () => readStored(key),
    rememberedOnServer,
  );
}

export function remember(key: string, value: string): void {
  if (writeStored(key, value)) notifyListeners();
}

export function forget(key: string): void {
  clearStored(key);
  notifyListeners();
}

/** The Sleeper username, shared by the leagues page and the calculator. */
export const USERNAME_STORAGE_KEY = "fantasy-magic:sleeper-username";

/** The league the calculator is synced to. Its presence is what "synced" means on a reload. */
export const LEAGUE_STORAGE_KEY = "fantasy-magic:calculator-league";
