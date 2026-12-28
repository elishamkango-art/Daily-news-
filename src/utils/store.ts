import { readJson, writeJson } from "./storage";

/**
 * A tiny persistent store compatible with React's useSyncExternalStore.
 * State lives in localStorage so it survives closing the app.
 */
export function createPersistentStore<T>(key: string, sanitize: (raw: unknown) => T) {
  let state: T | undefined;
  const listeners = new Set<() => void>();

  const load = () => sanitize(readJson<unknown>(key, null));

  function get(): T {
    if (state === undefined) state = load();
    return state;
  }

  function set(next: T): void {
    state = next;
    writeJson(key, next);
    listeners.forEach((listener) => listener());
  }

  function subscribe(listener: () => void): () => void {
    listeners.add(listener);
    const onStorage = (event: StorageEvent) => {
      if (event.key === `dnm:${key}`) {
        state = load();
        listener();
      }
    };
    window.addEventListener("storage", onStorage); // keeps two open tabs in sync
    return () => {
      listeners.delete(listener);
      window.removeEventListener("storage", onStorage);
    };
  }

  /** Forget the in-memory copy (used by tests). */
  function reload(): void {
    state = undefined;
    listeners.forEach((listener) => listener());
  }

  return { get, set, subscribe, reload };
}
