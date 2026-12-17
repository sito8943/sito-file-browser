import type { CSSProperties } from "react";
import type { FontAwesomeIconProps } from "@fortawesome/react-fontawesome";

export type IconProps = FontAwesomeIconProps;

export type FluentGlyphProps = {
  // Code point in the Segoe Fluent Icons font (see FLUENT_GLYPHS).
  codePoint: number;
  className?: string;
  style?: CSSProperties;
};
