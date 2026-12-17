import { isMacPlatform } from "@/shared/keymap/utils";
import {
  UI_STYLE,
  UI_STYLE_ATTRIBUTE,
  type UiStyle,
  type UiStyleAttribute,
} from "@/shared/constants";

// WebView2 reports "Windows NT" in its user agent; @sito/commands only detects macOS.
export const isWindowsPlatform = (): boolean =>
  typeof navigator !== "undefined" && navigator.userAgent.includes("Windows");

// The platform look an interface style resolves to on this machine, or null for Sito's own look.
// NATIVE follows the OS (macOS → mac, Windows → windows, Linux has no native look yet); WINDOWS is
// offered everywhere so the Explorer look can be used (and previewed) off Windows too. Unknown
// stored values fall back to Sito.
export const resolveUiStyle = (style: UiStyle): UiStyleAttribute | null => {
  if (style === UI_STYLE.WINDOWS) return UI_STYLE_ATTRIBUTE.WINDOWS;
  if (style !== UI_STYLE.NATIVE) return null;
  if (isMacPlatform()) return UI_STYLE_ATTRIBUTE.MAC;
  if (isWindowsPlatform()) return UI_STYLE_ATTRIBUTE.WINDOWS;
  return null;
};

// Whether the resolved look also owns the window chrome (title bar, material, system icons): only
// when it matches the OS the app runs on. The Windows look on macOS stays CSS-only.
export const hasNativeChrome = (style: UiStyle): boolean => {
  const resolved = resolveUiStyle(style);
  if (resolved === UI_STYLE_ATTRIBUTE.MAC) return true;
  return resolved === UI_STYLE_ATTRIBUTE.WINDOWS && isWindowsPlatform();
};
