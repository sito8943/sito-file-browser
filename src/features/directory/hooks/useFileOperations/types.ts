import type { ClipboardMode } from "@/features/directory/constants";

import type { BATCH_OPERATION } from "../useBatchFailures";

export type Clipboard = { paths: string[]; mode: ClipboardMode } | null;

// A completed transfer: an item that was at `from` and now lives at `to` (real, conflict-resolved
// destination). Undo/redo builders track each item's live location off these pairs. `replaced` is set
// when the user chose to replace the item that had its name.
export type Transfer = { from: string; to: string; replaced?: ReplacedItem };

// The item a transfer replaced: its real path in the Trash, or null when the platform doesn't tell.
export type ReplacedItem = { inTrash: string | null };

// An item moved to the Trash, and its real path there when the platform tells it.
export type TrashedItem = { from: string; inTrash: string | null };

// In-flight batch operation, for the status-bar progress bar. `done` counts completed items
// out of `total` (item-level granularity: one tick per path).
export type OperationProgress = { label: string; done: number; total: number };

export type UseFileOperationsArgs = {
  path: string;
  refreshDir: () => void;
  setSelectedIDs: (ids: string[]) => void;
  // Navigate to `destDir` and select `paths` there once its listing loads (drives the clickable
  // "jump to the moved/copied/restored file" toasts). Pass an empty `paths` to just navigate.
  revealEntries: (destDir: string, paths: string[]) => void;
};

// Batch operations that show a status-bar progress bar (restore has none).
export type ProgressOperation = Exclude<
  (typeof BATCH_OPERATION)[keyof typeof BATCH_OPERATION],
  typeof BATCH_OPERATION.RESTORE
>;

export type ProgressLabels = {
  plain: () => string;
  counted: (n: number, total: number) => string;
};
