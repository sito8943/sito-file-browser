import { useEffect, useRef, useState } from "react";

import { useStateContext } from "@/shared/providers/StateProvider";

import { expandHome } from "../../utils";
import {
  HIDDEN_PREFIX,
  MAX_PATH_SUGGESTIONS,
  SUGGESTION_DEBOUNCE_MS,
} from "./constants";
import { splitTypedPath } from "./utils";

// Folder completions for a typed local path: lists the parent folder (debounced, last listing
// cached so typing within one folder costs a single read) and keeps the subfolders whose name
// starts with the last typed segment (case-insensitive). Remote/virtual paths yield none.
export const usePathSuggestions = (typed: string, enabled: boolean) => {
  const { fs } = useStateContext();
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const cacheRef = useRef<{ parent: string; dirs: string[] } | null>(null);

  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(async () => {
      const split = enabled ? splitTypedPath(await expandHome(typed)) : null;
      if (!split) {
        if (!cancelled) setSuggestions([]);
        return;
      }
      const { parent, prefix } = split;
      let dirs =
        cacheRef.current?.parent === parent ? cacheRef.current.dirs : null;
      if (!dirs) {
        try {
          const entries = await fs.readDirectory(parent);
          dirs = entries.filter((e) => e.metadata.isDir).map((e) => e.path);
        } catch {
          dirs = []; // Missing/unreadable parent: nothing to suggest.
        }
        cacheRef.current = { parent, dirs };
      }
      if (cancelled) return;
      const needle = prefix.toLowerCase();
      const showHidden = prefix.startsWith(HIDDEN_PREFIX);
      setSuggestions(
        dirs
          .filter((dir) => {
            const name = dir.slice(dir.lastIndexOf("/") + 1);
            if (!showHidden && name.startsWith(HIDDEN_PREFIX)) return false;
            return name.toLowerCase().startsWith(needle);
          })
          .slice(0, MAX_PATH_SUGGESTIONS),
      );
    }, SUGGESTION_DEBOUNCE_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [typed, enabled, fs]);

  return enabled ? suggestions : [];
};
