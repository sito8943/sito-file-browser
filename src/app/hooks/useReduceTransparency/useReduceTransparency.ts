import { useEffect } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";

import { isMacPlatform } from "@/shared/keymap";
import { getReduceTransparency } from "@/shared/services/api";

// Mirrors macOS Reduce transparency (Accessibility › Display) as data-reduce-transparency on
// <html>; theme.css then drops blur and makes translucent surfaces solid, in both styles (HIG:
// respect the system's accessibility settings). Re-read on focus: it changes in System Settings.
export const useReduceTransparency = () => {
  useEffect(() => {
    if (!isMacPlatform()) return;
    const root = document.documentElement;
    let disposed = false;
    const refresh = () => {
      getReduceTransparency()
        .then((reduce) => {
          if (disposed) return;
          if (reduce) root.dataset.reduceTransparency = "true";
          else delete root.dataset.reduceTransparency;
        })
        .catch((err) =>
          console.error("Failed to read Reduce transparency:\n" + err),
        );
    };
    refresh();
    const unlisten = getCurrentWindow().onFocusChanged(({ payload }) => {
      if (payload) refresh();
    });
    return () => {
      disposed = true;
      void unlisten.then((stop) => stop());
    };
  }, []);
};
