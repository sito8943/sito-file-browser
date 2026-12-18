import type { BATCH_OPERATION } from "./constants";

export type BatchOperation =
  (typeof BATCH_OPERATION)[keyof typeof BATCH_OPERATION];

// One item of a batch that failed, with the backend's reason.
export type OperationFailure = { path: string; reason: string };

// The last batch with failures: kept (status-bar marker) until the user dismisses it.
export type FailedBatch = {
  operation: BatchOperation;
  failures: OperationFailure[];
  // Items the batch tried, failed ones included.
  total: number;
};

export type BatchMessages = {
  single: (name: string, reason: string) => string;
  partial: (done: number, total: number, failed: number) => string;
};
