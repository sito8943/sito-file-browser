import type { IconProp } from "@fortawesome/fontawesome-svg-core";

import { SYSTEM_ICON_KEY } from "@/shared/constants";

import { FLUENT_GLYPHS, SF_SYMBOLS } from "./constants";

// The Font Awesome icon name behind any accepted `icon` prop shape (definition, [prefix, name] or
// bare name).
const iconName = (icon: IconProp): string => {
  if (typeof icon === "string") return icon;
  if (Array.isArray(icon)) return icon[1];
  return icon.iconName;
};

// The system-icon key of the SF Symbol replacing `icon`, or null when it has none.
export const sfSymbolKey = (icon: IconProp): string | null => {
  const symbol = SF_SYMBOLS[iconName(icon)];
  return symbol ? `${SYSTEM_ICON_KEY.SYMBOL}${symbol}` : null;
};

// The Segoe Fluent Icons code point replacing `icon`, or null when it has none.
export const fluentCodePoint = (icon: IconProp): number | null =>
  FLUENT_GLYPHS[iconName(icon)] ?? null;
