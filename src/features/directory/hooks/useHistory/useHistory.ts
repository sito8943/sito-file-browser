import { useCallback, useRef, useState } from "react";

import { HISTORY_STATUS } from "./constants";
import type { HistoryEntry, HistoryResult } from "./types";

// Undo/redo stack for reversible filesystem actions. Recording a new action clears the redo
// branch (standard linear-history semantics). undo()/redo() run the entry's async reverse/replay
// and move it to the other stack; a busy guard prevents overlapping runs from a key-repeat. They
// resolve to what happened, for the caller's toast; a throwing entry propagates so the caller can surface the failure, and the entry is dropped rather
// than left to wedge the stack.
export const useHistory = () => {
  const undoStack = useRef<HistoryEntry[]>([]);
  const redoStack = useRef<HistoryEntry[]>([]);
  const busy = useRef(false);
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);

  const sync = useCallback(() => {
    setCanUndo(undoStack.current.length > 0);
    setCanRedo(redoStack.current.length > 0);
  }, []);

  const record = useCallback(
    (entry: HistoryEntry) => {
      undoStack.current.push(entry);
      redoStack.current = [];
      sync();
    },
    [sync],
  );

  const undo = useCallback(async (): Promise<HistoryResult> => {
    if (busy.current) return { status: HISTORY_STATUS.BUSY };
    const entry = undoStack.current.pop();
    sync();
    if (!entry) return { status: HISTORY_STATUS.EMPTY };
    busy.current = true;
    try {
      const notRestored = await entry.undo();
      redoStack.current.push(entry);
      return { status: HISTORY_STATUS.DONE, label: entry.label, notRestored };
    } finally {
      busy.current = false;
      sync();
    }
  }, [sync]);

  const redo = useCallback(async (): Promise<HistoryResult> => {
    if (busy.current) return { status: HISTORY_STATUS.BUSY };
    const entry = redoStack.current.pop();
    sync();
    if (!entry) return { status: HISTORY_STATUS.EMPTY };
    busy.current = true;
    try {
      await entry.redo();
      undoStack.current.push(entry);
      return {
        status: HISTORY_STATUS.DONE,
        label: entry.label,
        notRestored: [],
      };
    } finally {
      busy.current = false;
      sync();
    }
  }, [sync]);

  return { record, undo, redo, canUndo, canRedo };
};
