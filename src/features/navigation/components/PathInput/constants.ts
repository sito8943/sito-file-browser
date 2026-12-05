// Gap (px) between the path field and the suggestions/history dropdown rendered below it.
export const PATH_DROPDOWN_GAP = 4;

// No highlighted dropdown row (Enter then commits the typed draft).
export const NO_ACTIVE_ITEM = -1;

// Where a dropdown row comes from: a completion of the typed path, or the session folder history.
export const PATH_ITEM_KIND = {
  SUGGESTION: "suggestion",
  HISTORY: "history",
} as const;

// ARIA wiring of the field + dropdown as a combobox (named so they aren't flagged as UI text).
export const PATH_FIELD_ARIA = {
  FIELD_ROLE: "combobox",
  LIST_ROLE: "listbox",
  ITEM_ROLE: "option",
  AUTOCOMPLETE: "list",
} as const;
