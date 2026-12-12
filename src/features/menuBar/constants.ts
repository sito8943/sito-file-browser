// What a menu-bar row is: one of our keymap actions, or a native macOS item.
export const MENU_BAR_ENTRY = {
  ACTION: "action",
  SYSTEM: "system",
} as const;

// Menus macOS fills in itself: the Window menu lists open windows, the Help menu gets the search
// field.
export const MENU_BAR_ROLE = {
  WINDOW: "window",
  HELP: "help",
} as const;

// Digit keys also need their `code` (Digit1…) to match tab / pinned-folder shortcuts.
export const DIGIT_KEY = /^[0-9]$/;
