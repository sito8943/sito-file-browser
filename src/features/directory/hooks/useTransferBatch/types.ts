import type { FileSystemManager } from "@/shared/managers/FileSystemManager";
import type { OnConflict } from "@/shared/services/api";

import type { OperationFailure } from "../useBatchFailures";
import type { OperationProgress, Transfer } from "../useFileOperations/types";

export type UseTransferBatchArgs = {
  fs: FileSystemManager;
  setProgress: (progress: OperationProgress | null) => void;
};

// An item to copy or move, and what to do if its name is taken.
export type TransferItem = { source: string; onConflict: OnConflict };

// The running batch the user can cancel. `cancelling` holds from the click until it stops.
export type CancellableBatch = { id: string; cancelling: boolean };

// What the status bar needs for its cancel button.
export type TransferCancel = { cancelling: boolean; onCancel: () => void };

export type TransferBatchResult = {
  // Source → real destination (conflict-renamed if needed), for the reveal toast and undo.
  transfers: Transfer[];
  // Copied links whose target was not copied with them.
  outsideLinks: number;
  // Paths left on a server of replaced items that couldn't be deleted completely.
  leftovers: string[];
  failures: OperationFailure[];
  // True when the user stopped the batch before its last item was done.
  cancelled: boolean;
};
