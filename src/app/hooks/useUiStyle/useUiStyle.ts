import { useEffect } from "react";

import { isMacPlatform } from "@/shared/keymap";
import { UI_STYLE, UI_STYLE_ATTRIBUTE, type UiStyle } from "@/shared/constants";

// Applies the interface style by reflecting it as data-style="…" on <html>; theme.css maps that
// attribute to the platform's token overrides (font, system accent, selection colours). NATIVE only
// resolves on macOS today — anywhere else, or for an unknown stored value, the attribute is removed
// and the app keeps its own look. Independent of theme and accent (see useTheme, useAccent).
export const useUiStyle = (style: UiStyle) => {
  useEffect(() => {
    const root = document.documentElement;
    if (style === UI_STYLE.NATIVE && isMacPlatform()) {
      root.dataset.style = UI_STYLE_ATTRIBUTE.MAC;
    } else {
      delete root.dataset.style;
    }
  }, [style]);
};
