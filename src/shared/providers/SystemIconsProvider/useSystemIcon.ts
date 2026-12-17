import {
  useCallback,
  useContext,
  useEffect,
  useSyncExternalStore,
} from "react";

import { SystemIconsContext } from "./SystemIconsContext";

// The asset URL of a system icon (macOS / Windows), or undefined while it loads, when it can't be
// rendered, when `key` is null, or when system icons are off (Sito style, or a platform look off its
// own OS). Starts the load on first use.
export const useSystemIcon = (
  key: string | null,
  size: number,
): string | undefined => {
  const manager = useContext(SystemIconsContext);
  const active = manager && key ? key : null;

  const subscribe = useCallback(
    (listener: () => void) =>
      manager && active ? manager.subscribe(active, listener) : () => {},
    [manager, active],
  );
  const src = useSyncExternalStore(subscribe, () =>
    manager && active ? manager.get(active) : undefined,
  );

  useEffect(() => {
    if (manager && active) manager.load(active, size);
  }, [manager, active, size]);

  return src ?? undefined;
};
