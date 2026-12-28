import type { HISTORY_STATUS } from "./constants";

// One reversible filesystem action on the undo/redo stack. `undo` reverses it, `redo` re-applies
// it; both are async (they run filesystem operations) and recapture live paths so repeated
// undo/redo cycles stay correct even when a conflict-rename changes where an item lands. `label`
// is the human name of what was acted on (e.g. `"file.txt"` or "3 items"), shown in the toast.
// `undo` resolves to the items it couldn't bring back from the Trash; the rest was undone.
export type HistoryEntry = {
  label: string;
  undo: () => Promise<string[]>;
  redo: () => Promise<void>;
};

export type HistoryResult =
  | {
      status: typeof HISTORY_STATUS.DONE;
      label: string;
      // Paths that couldn't be brought back from the Trash.
      notRestored: string[];
    }
  | { status: typeof HISTORY_STATUS.EMPTY }
  | { status: typeof HISTORY_STATUS.BUSY };
