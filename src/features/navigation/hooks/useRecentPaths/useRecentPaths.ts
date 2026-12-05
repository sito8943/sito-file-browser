import { useSyncExternalStore } from "react";

import { MAX_RECENT_PATHS } from "./constants";

// Session-only, app-wide history of visited local folders (not persisted, not per tab: the
// back/forward buttons already cover per-tab history). Same tiny external-store shape as
// recentSearches so the PathBar (which records) and the path field (which reads/clears) share it.

let recents: string[] = [];
const listeners = new Set<() => void>();

const emit = () => listeners.forEach((listener) => listener());

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

// Move a path to the front (de-duped, capped). No-op for blank paths.
const add = (path: string) => {
  if (!path) return;
  if (recents[0] === path) return;
  recents = [path, ...recents.filter((r) => r !== path)].slice(
    0,
    MAX_RECENT_PATHS,
  );
  emit();
};

const clear = () => {
  if (!recents.length) return;
  recents = [];
  emit();
};

export const recentPathsStore = { add, clear, get: () => recents };

// React binding for the store; returns the list plus the mutators.
export const useRecentPaths = () => {
  const list = useSyncExternalStore(subscribe, () => recents);
  return { recentPaths: list, addRecentPath: add, clearRecentPaths: clear };
};
