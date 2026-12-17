import { createContext } from "react";

import type { SystemIconManager } from "@/shared/managers/SystemIconManager";
import type { GlyphSet } from "@/shared/constants";

// The manager while system icons are enabled; null (the default, also outside the provider — e.g.
// the Preview/Properties windows) keeps every icon on its Font Awesome glyph.
export const SystemIconsContext = createContext<SystemIconManager | null>(null);

// The system glyph set interface icons switch to, or null to keep Font Awesome (same lifetime as
// the manager above).
export const GlyphSetContext = createContext<GlyphSet | null>(null);
