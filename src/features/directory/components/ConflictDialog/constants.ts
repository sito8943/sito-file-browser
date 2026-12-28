// id wiring the dialog title to its aria-labelledby.
export const CONFLICT_TITLE_ID = "conflict-dialog-title";

// What to do with an item whose name is already taken in the destination.
export const CONFLICT_CHOICE = {
  SKIP: "skip",
  REPLACE: "replace",
  KEEP_BOTH: "keepBoth",
} as const;
