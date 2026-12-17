import type { UiStyle, UiStyleAttribute } from "@/shared/constants";
import { resolveUiStyle } from "@/shared/utils";

import { useSettings } from "../../providers/SettingsProvider";

// The platform look in effect (the data-style value: mac, windows), or null for the Sito look.
// For components whose markup, not only their CSS, follows the look.
export const useResolvedUiStyle = (): UiStyleAttribute | null => {
  const { settings } = useSettings();
  return resolveUiStyle(settings.uiStyle as UiStyle);
};
