import { useEffect } from "react";

import { isMacPlatform } from "@/shared/keymap";
import { setNativeChrome } from "@/shared/services/api";
import { hasNativeChrome, isWindowsPlatform } from "@/shared/utils";
import { THEME, type Theme, type UiStyle } from "@/shared/constants";

import { NATIVE_CHROME_ATTRIBUTE } from "./constants";

// Switches this browser window's native chrome with the interface style. macOS: the title bar turns
// into an overlay (the tab bar takes its place, Finder-style) with Sidebar vibrancy. Windows: the
// system title bar is dropped for the app's own (tabs + caption buttons, see CaptionButtons) over
// Mica Alt, as in File Explorer. Any other style restores the standard title bar. Browser windows
// only — the Preview/Properties panels keep their own chrome. On success the platform is mirrored
// as data-native-chrome on <html>, so CSS only goes see-through where a material is really behind
// it (the Windows look on macOS stays solid). Nothing to do on Linux.
export const useNativeChrome = (style: UiStyle, theme: Theme) => {
  useEffect(() => {
    const platform = isMacPlatform()
      ? NATIVE_CHROME_ATTRIBUTE.MAC
      : isWindowsPlatform()
        ? NATIVE_CHROME_ATTRIBUTE.WINDOWS
        : null;
    if (!platform) return;
    const root = document.documentElement;
    const enabled = hasNativeChrome(style);
    // Mica follows the system theme unless the app forces one (THEME.SYSTEM → null).
    const dark = theme === THEME.SYSTEM ? null : theme === THEME.DARK;
    setNativeChrome(enabled, dark)
      .then(() => {
        if (enabled) root.dataset.nativeChrome = platform;
        else delete root.dataset.nativeChrome;
      })
      .catch((err) => {
        delete root.dataset.nativeChrome;
        console.error("Failed to switch native window chrome:\n" + err);
      });
  }, [style, theme]);
};
