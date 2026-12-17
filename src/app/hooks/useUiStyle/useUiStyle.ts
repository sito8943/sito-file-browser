import { useEffect } from "react";

import { resolveUiStyle } from "@/shared/utils";
import type { UiStyle } from "@/shared/constants";

// Applies the interface style by reflecting it as data-style="…" on <html>; theme.css maps that
// attribute to the platform's token overrides (font, palette, selection colours, Explorer layout).
// NATIVE resolves to the running OS (mac or windows, none on Linux); WINDOWS applies everywhere.
// For Sito or an unknown stored value the attribute is removed and the app keeps its own look.
// Independent of theme and accent (see useTheme, useAccent).
export const useUiStyle = (style: UiStyle) => {
  useEffect(() => {
    const root = document.documentElement;
    const resolved = resolveUiStyle(style);
    if (resolved) {
      root.dataset.style = resolved;
    } else {
      delete root.dataset.style;
    }
  }, [style]);
};
