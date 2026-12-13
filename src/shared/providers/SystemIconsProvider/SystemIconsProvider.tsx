import { useState } from "react";

import { SystemIconManager } from "@/shared/managers/SystemIconManager";

import { SystemIconsContext } from "./SystemIconsContext";
import type { SystemIconsProviderProps } from "./types";

// Exposes the system-icon cache to Icon (SF Symbols) and EntryIcon (Finder icons) while the native
// macOS style is on. One manager per window lives for the window's lifetime, so switching the style
// off and on again reuses what was already rendered.
export const SystemIconsProvider = ({
  enabled,
  children,
}: SystemIconsProviderProps) => {
  const [manager] = useState(() => new SystemIconManager());
  return (
    <SystemIconsContext.Provider value={enabled ? manager : null}>
      {children}
    </SystemIconsContext.Provider>
  );
};
