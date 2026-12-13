import { useEffect } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";

import { isMacPlatform } from "@/shared/keymap";
import { getSidebarSize } from "@/shared/services/api";
import { SIDEBAR_SIZE, UI_STYLE, type UiStyle } from "@/shared/constants";

import { KNOWN_SIDEBAR_SIZES } from "./constants";

// Native macOS style: mirrors the user's sidebar size (System Settings › Appearance) as
// data-sidebar-size on <html>, so theme.css sizes sidebar rows, text and glyphs like Finder's.
// Re-read when the window gains focus, since the setting changes while the app is in the background.
// Removed in Sito's own style, which keeps its fixed sidebar metrics.
export const useSidebarSize = (style: UiStyle) => {
  useEffect(() => {
    const root = document.documentElement;
    if (style !== UI_STYLE.NATIVE || !isMacPlatform()) {
      delete root.dataset.sidebarSize;
      return;
    }
    let disposed = false;
    const refresh = () => {
      getSidebarSize()
        .then((size) => {
          if (disposed) return;
          root.dataset.sidebarSize = KNOWN_SIDEBAR_SIZES.has(size)
            ? size
            : SIDEBAR_SIZE.MEDIUM;
        })
        .catch((err) => console.error("Failed to read sidebar size:\n" + err));
    };
    refresh();
    const unlisten = getCurrentWindow().onFocusChanged(({ payload }) => {
      if (payload) refresh();
    });
    return () => {
      disposed = true;
      void unlisten.then((stop) => stop());
      delete root.dataset.sidebarSize;
    };
  }, [style]);
};
