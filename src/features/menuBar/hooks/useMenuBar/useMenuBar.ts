import { useEffect, useRef } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";

import { isMacPlatform, useKeymap, type KeymapAction } from "@/shared/keymap";
import { USAGE_PREFIX, usageFeature, useUsage } from "@/shared/usage";

import { MENU_BAR_SECTIONS } from "../../sections";
import type { BuiltMenuBar } from "../../types";
import { buildMenuBar, installMenuBar, keyboardEventFor } from "../../utils";

// Installs the macOS menu bar for this browser window and re-installs it whenever the window gains
// focus, so with several windows open a menu click reaches the one in front. A click replays the
// action's current shortcut on the page (see keyboardEventFor); it is counted as `menu_bar.<action>`.
export const useMenuBar = () => {
  const { keymap } = useKeymap();
  const { track } = useUsage();
  const keymapRef = useRef(keymap);
  const trackRef = useRef(track);

  useEffect(() => {
    keymapRef.current = keymap;
    trackRef.current = track;
  }, [keymap, track]);

  useEffect(() => {
    if (!isMacPlatform()) return;
    let bar: BuiltMenuBar | null = null;
    let disposed = false;

    const run = (action: KeymapAction) => {
      const event = keyboardEventFor(keymapRef.current[action], true);
      if (!event) return;
      trackRef.current(usageFeature(USAGE_PREFIX.MENU_BAR, action));
      document.body.dispatchEvent(event);
    };
    const install = () => {
      if (!bar) return;
      installMenuBar(bar).catch((err) =>
        console.error("Failed to set the menu bar:\n" + err),
      );
    };

    buildMenuBar(MENU_BAR_SECTIONS, run)
      .then((built) => {
        if (disposed) return;
        bar = built;
        install();
      })
      .catch((err) => console.error("Failed to build the menu bar:\n" + err));

    const unlisten = getCurrentWindow().onFocusChanged(({ payload }) => {
      if (payload) install();
    });
    return () => {
      disposed = true;
      void unlisten.then((stop) => stop());
    };
  }, []);
};
