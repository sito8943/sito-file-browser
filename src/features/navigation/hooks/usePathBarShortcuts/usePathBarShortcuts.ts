import { KEY } from "@/shared/constants";
import { KEYMAP_ACTION, useHotkey } from "@/shared/keymap";

import type { UsePathBarShortcutsArgs } from "./types";

// PathBar command shortcuts resolved from the keymap: history navigation (back/forward/up/home),
// the list/grid view toggle, show-hidden, info panel, search, and focus-path.
// Ignored while typing in inputs unless noted.
export const usePathBarShortcuts = ({
  goBack,
  goForward,
  goUp,
  goHome,
  toggleView,
  toggleHidden,
  toggleInfo,
  toggleSearch,
  focusPath,
  closeSearch,
  searchActive,
}: UsePathBarShortcutsArgs) => {
  useHotkey(KEYMAP_ACTION.NAV_BACK, goBack);
  useHotkey(KEYMAP_ACTION.NAV_FORWARD, goForward);
  useHotkey(KEYMAP_ACTION.NAV_UP, goUp);
  useHotkey(KEYMAP_ACTION.GO_HOME, goHome);
  useHotkey(KEYMAP_ACTION.TOGGLE_VIEW, toggleView);
  useHotkey(KEYMAP_ACTION.TOGGLE_HIDDEN, toggleHidden);
  useHotkey(KEYMAP_ACTION.TOGGLE_INFO, toggleInfo);
  useHotkey(KEYMAP_ACTION.SEARCH, toggleSearch);
  // Allowed while typing, so it also jumps from the search field to the path field.
  useHotkey(KEYMAP_ACTION.FOCUS_PATH, () => focusPath?.(), {
    allowInInput: true,
  });
  // Plain Backspace has no navigation action, but WKWebView still treats it as browser-history
  // back. Cancel only that native fallback and let registered handlers continue: type-to-find may
  // edit its query, and an explicit user keymap binding may still own the key.
  useHotkey({ keys: [KEY.BACKSPACE] }, (event) => {
    event.preventDefault();
    return false;
  });
  // Escape clears the search whether or not the input is focused (allowInInput), so it works
  // both while typing and while browsing the results.
  useHotkey({ keys: [KEY.ESCAPE] }, closeSearch, {
    when: searchActive,
    allowInInput: true,
  });
};
