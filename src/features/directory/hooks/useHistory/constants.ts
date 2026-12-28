// How an undo or redo ended.
export const HISTORY_STATUS = {
  DONE: "done",
  EMPTY: "empty", // nothing to undo or redo
  BUSY: "busy", // another one is still running
} as const;
