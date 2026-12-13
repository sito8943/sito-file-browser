import type { CSSProperties } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";

import { classNames } from "@/shared/utils";
import { SYSTEM_SYMBOL_SIZE } from "@/shared/constants";
import { useSystemIcon } from "@/shared/providers/SystemIconsProvider";

import "@/styles/components/Icon.css";

import type { IconProps } from "./types";
import { sfSymbolKey } from "./utils";

// Font Awesome glyph, swapped for its SF Symbol under the native macOS style (see SF_SYMBOLS). The
// symbol is an empty <svg> carrying FA's own sizing class and painted with currentColor through the
// symbol as a mask, so every existing `svg` rule (colour, font-size, alignment) applies unchanged.
// Spinning glyphs always stay Font Awesome.
const Icon = ({ className, ...props }: IconProps) => {
  const animated = Boolean(props.spin);
  const symbol = useSystemIcon(
    animated ? null : sfSymbolKey(props.icon),
    SYSTEM_SYMBOL_SIZE,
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
