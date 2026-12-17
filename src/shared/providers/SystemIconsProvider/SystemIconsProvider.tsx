import { useState } from "react";

import { SystemIconManager } from "@/shared/managers/SystemIconManager";

import { GlyphSetContext, SystemIconsContext } from "./SystemIconsContext";
import type { SystemIconsProviderProps } from "./types";

// Exposes the system-icon cache to Icon (SF Symbols) and EntryIcon (Finder / Windows shell icons),
// plus the glyph set Icon draws, while a platform look runs on its own OS. One manager per window
// lives for the window's lifetime, so switching the style off and on again reuses what was already
// rendered.
export const SystemIconsProvider = ({
  enabled,
  glyphs,
  children,
}: SystemIconsProviderProps) => {
  const [manager] = useState(() => new SystemIconManager());
  return (
    <SystemIconsContext.Provider value={enabled ? manager : null}>
      <GlyphSetContext.Provider value={enabled ? glyphs : null}>
        {children}
      </GlyphSetContext.Provider>
    </SystemIconsContext.Provider>
  );
};
