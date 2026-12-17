import type { ReactNode } from "react";

import type { GlyphSet } from "@/shared/constants";

export type SystemIconsProviderProps = {
  // True only for a platform look on its own OS (native macOS, Windows on Windows); otherwise no
  // system icon is requested and no glyph set is offered.
  enabled: boolean;
  // Which system glyphs replace Font Awesome interface icons while enabled (see Icon).
  glyphs: GlyphSet;
  children: ReactNode;
};
