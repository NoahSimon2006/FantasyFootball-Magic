// A localStorage wrapper that can't break a page. Storage throws in some private windows
// and when site data is blocked (even reading `window.localStorage` can throw a
// SecurityError), and it doesn't exist during server rendering. Every caller treats
// stored values as a convenience (e.g. the remembered Sleeper username), so failing
// quietly to "nothing stored" is the right behavior, not an error worth logging.

function storage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null; // Access itself was refused; behave as if there is no storage.
  }
}

/** The stored string for `key`, or null when nothing is stored or storage is unusable. */
export function readStored(key: string): string | null {
  try {
    return storage()?.getItem(key) ?? null;
  } catch {
    return null; // Reads can throw when storage is blocked; nothing is remembered then.
  }
}

/** Stores `value` under `key`. Returns false when storage is unusable or full. */
export function writeStored(key: string, value: string): boolean {
  const store = storage();
  if (store === null) return false;
  try {
    store.setItem(key, value);
    return true;
  } catch {
    return false; // Quota exceeded or blocked; the value just isn't remembered.
  }
}

/** Forgets `key`. Does nothing when storage is unusable. */
export function clearStored(key: string): void {
  try {
    storage()?.removeItem(key);
  } catch {
    // Blocked storage has nothing of ours to clear.
  }
}
