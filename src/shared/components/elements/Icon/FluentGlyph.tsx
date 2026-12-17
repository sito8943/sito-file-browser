import { classNames } from "@/shared/utils";

import "@/styles/components/Icon.css";

import {
  FLUENT_GLYPH_ANCHOR,
  FLUENT_GLYPH_BOX,
  FLUENT_GLYPH_VIEWBOX,
} from "./constants";
import type { FluentGlyphProps } from "./types";

// A Segoe Fluent Icons glyph drawn from the system icon font (Windows look on Windows). It is an
// svg carrying FA's own sizing class, like the SF Symbol in Icon, so every existing `svg` rule
// (colour, font-size, alignment) applies unchanged; the text is painted with currentColor.
const FluentGlyph = ({ codePoint, className, style }: FluentGlyphProps) => (
  <svg
    className={classNames("svg-inline--fa", "Icon", "fluent_glyph", className)}
    style={style}
    viewBox={FLUENT_GLYPH_VIEWBOX}
    aria-hidden="true"
    focusable="false"
  >
    <text
      x={FLUENT_GLYPH_BOX / 2}
      y={FLUENT_GLYPH_BOX}
      fontSize={FLUENT_GLYPH_BOX}
      textAnchor={FLUENT_GLYPH_ANCHOR}
    >
      {String.fromCodePoint(codePoint)}
    </text>
  </svg>
);

export default FluentGlyph;
