import { useContext } from "react";

import { GlyphSetContext } from "./SystemIconsContext";

// The system glyph set interface icons draw (SF Symbols / Segoe Fluent Icons), or null for Font
// Awesome.
export const useGlyphSet = () => useContext(GlyphSetContext);
