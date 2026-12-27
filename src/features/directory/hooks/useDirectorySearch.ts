import { useEffect, useRef, useState } from "react";

import { useStateContext } from "@/shared/providers/StateProvider";
import { recentSearchesStore } from "@/shared/search/recentSearches";
import { DirEntry } from "@/shared/models";
import { USAGE_EVENT, useUsage } from "@/shared/usage";

// Wait this long after the last keystroke before hitting the (recursive, IO-bound) backend search.
const SEARCH_DEBOUNCE_MS = 300;

// Recursive search of the current folder, driven by the per-tab `search` query. Debounced; while a
// query is active the directory view shows these results instead of the folder's own entries. A
// query that settles with at least one result is recorded as a recent search.
// Every refreshDir (after delete/rename/move/paste/undo, or a watcher event) swaps `dirContent`;
// that re-runs the search too, so results for removed/renamed entries don't linger. Those reruns
// keep the current results on screen and aren't counted as a new search. One asked for during a run
// waits for it: restarting would never finish in a folder that keeps changing.
export const useDirectorySearch = () => {
  const { fs, path, search, dirContent } = useStateContext();
  const query = search.trim();
  const searchActive = query.length > 0;
  const { track } = useUsage();

  const [results, setResults] = useState<DirEntry[]>([]);
  const [searching, setSearching] = useState(false);
  // Query (scoped to its folder) last counted, so refresh-driven reruns of it aren't re-counted.
  const lastRunRef = useRef<string | null>(null);
  // Repeats the active search after a refresh, or null when there is none.
  const rerunRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (!searchActive) {
      // Outputs are derived as empty below (no state to reset); re-typing the same query later
      // is a new search again.
      lastRunRef.current = null;
      return;
    }

    let cancelled = false;
    let timer: number | undefined;
    let running = false;
    let again = false;

    const finish = () => {
      running = false;
      setSearching(false);
      if (!again) return;
      again = false;
      schedule();
    };
    const run = () => {
      timer = undefined;
      running = true;
      // Counted here, once the query has settled past the debounce: one count per search run,
      // not per keystroke typed into the field, nor per refresh-driven rerun.
      const runKey = `${path}\n${query}`;
      const isNewRun = lastRunRef.current !== runKey;
      if (isNewRun) {
        lastRunRef.current = runKey;
        track(USAGE_EVENT.SEARCH.RUN);
      }
      setSearching(true);
      fs.searchDirectory(path, query)
        .then((found) => {
          if (cancelled) return;
          setResults(found);
          finish();
          if (isNewRun && found.length) recentSearchesStore.add(query);
        })
        .catch((error) => {
          if (cancelled) return;
          finish();
          console.error("Search failed:\n" + error);
        });
    };
    const schedule = () => {
      if (running) again = true;
      // A pending timer is kept, so steady refreshes can't postpone the search forever.
      else timer ??= window.setTimeout(run, SEARCH_DEBOUNCE_MS);
    };

    rerunRef.current = schedule;
    schedule();
    return () => {
      cancelled = true;
      rerunRef.current = null;
      window.clearTimeout(timer);
    };
  }, [fs, path, query, searchActive, track]);

  // dirContent is only the refresh signal (see above); its value isn't read.
  useEffect(() => {
    rerunRef.current?.();
  }, [dirContent]);

  // When no query is active the directory shows its own entries, so report empty/idle here.
  return {
    searchActive,
    searching: searchActive && searching,
    results: searchActive ? results : [],
  };
};
