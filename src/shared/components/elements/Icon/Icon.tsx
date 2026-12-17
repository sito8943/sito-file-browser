import type { CSSProperties } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";

import { classNames } from "@/shared/utils";
import { GLYPH_SET, SYSTEM_SYMBOL_SIZE } from "@/shared/constants";
import {
  useGlyphSet,
  useSystemIcon,
} from "@/shared/providers/SystemIconsProvider";

import "@/styles/components/Icon.css";

import FluentGlyph from "./FluentGlyph";
import type { IconProps } from "./types";
import { fluentCodePoint, sfSymbolKey } from "./utils";

// Font Awesome glyph, swapped for the platform's own under a native look: its SF Symbol on macOS
// (see SF_SYMBOLS) or its Segoe Fluent Icons glyph on Windows (see FLUENT_GLYPHS). The SF Symbol is
// an empty <svg> carrying FA's own sizing class and painted with currentColor through the symbol as
// a mask, so every existing `svg` rule (colour, font-size, alignment) applies unchanged; the Fluent
// glyph is an svg too (see FluentGlyph). Spinning glyphs always stay Font Awesome.
const Icon = ({ className, ...props }: IconProps) => {
  const animated = Boolean(props.spin);
  const glyphSet = useGlyphSet();
  const symbol = useSystemIcon(
    animated || glyphSet !== GLYPH_SET.SF_SYMBOLS
      ? null
      : sfSymbolKey(props.icon),
    SYSTEM_SYMBOL_SIZE,
  );
  const fluent =
    !animated && glyphSet === GLYPH_SET.FLUENT
      ? fluentCodePoint(props.icon)
      : null;

  if (fluent !== null)
    return (
      <FluentGlyph
        codePoint={fluent}
        className={className}
        style={props.style}
      />
    );

  if (symbol)
    return (
      <svg
        className={classNames("svg-inline--fa", "Icon", "sf_symbol", className)}
        style={
          { ...props.style, "--sf-symbol": `url("${symbol}")` } as CSSProperties
        }
        aria-hidden="true"
        focusable="false"
      />
    );

  return (
    <FontAwesomeIcon className={classNames("Icon", className)} {...props} />
  );
};

export default Icon;
