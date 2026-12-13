import { createContext } from "react";

import type { SystemIconManager } from "@/shared/managers/SystemIconManager";

// The manager while system icons are enabled; null (the default, also outside the provider — e.g.
// the Preview/Properties windows) keeps every icon on its Font Awesome glyph.
export const SystemIconsContext = createContext<SystemIconManager | null>(null);
