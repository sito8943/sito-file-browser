import { useEffect } from "react";

import { isMacPlatform } from "@/shared/keymap";
import { setNativeChrome } from "@/shared/services/api";
import { UI_STYLE, type UiStyle } from "@/shared/constants";

// Switches this browser window's native macOS chrome with the interface style: NATIVE turns the
// title bar into an overlay (the tab bar takes its place, Finder-style) with Sidebar vibrancy;
// SITO restores the standard title bar. Browser windows only — the Preview/Properties panels keep
// their own chrome. The CSS side (top insets clearing the traffic lights) keys off data-style="mac"
// (see useUiStyle). Nothing to do off macOS.
export const useNativeChrome = (style: UiStyle) => {
  useEffect(() => {
    if (!isMacPlatform()) return;
    setNativeChrome(style === UI_STYLE.NATIVE).catch((err) =>
      console.error("Failed to switch native window chrome:\n" + err),
    );
  }, [style]);
};
