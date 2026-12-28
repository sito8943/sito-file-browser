import type { FailedBatch } from "../../hooks/useBatchFailures";
import type { OperationProgress } from "../../hooks/useFileOperations";
import type { TransferCancel } from "../../hooks/useTransferBatch";

export type StatusBarProps = {
  total: number;
  selected: number;
  // The active search query (empty when not searching). When set, the status bar shows a
  // "Searching …" indicator on the left — the persistent cue that the view is a filtered result.
  search: string;
  // True while the search query is running (debounced backend walk in flight); shows a spinner
  // busy-indicator alongside the other loading indicators.
  searchLoading: boolean;
  computingSizes: boolean;
  // True while a settings change is being saved to settings.toml.
  savingSettings: boolean;
  // Current copy/move/delete batch, or null when idle.
  progress: OperationProgress | null;
  // Stops the running copy/move, or null when there is none that can be cancelled.
  cancelTransfer: TransferCancel | null;
  // Last batch with failures, kept until dismissed; its marker opens the details dialog.
  failedBatch: FailedBatch | null;
  onShowFailures: () => void;
};
