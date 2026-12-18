import { t } from "@/lang";

import type { BatchMessages, BatchOperation } from "./types";

// Batch file operations that report failures (see useBatchFailures).
export const BATCH_OPERATION = {
  COPY: "copy",
  MOVE: "move",
  TRASH: "trash",
  DELETE: "delete",
  RESTORE: "restore",
} as const;

// Toast text per operation: the exact error when the batch was one item, otherwise one summary.
export const BATCH_MESSAGES: Record<BatchOperation, BatchMessages> = {
  [BATCH_OPERATION.COPY]: {
    single: (name, reason) => t.errors.paste(name, reason),
    partial: (done, total, failed) =>
      t.directory.batchPartial.copy(done, total, failed),
  },
  [BATCH_OPERATION.MOVE]: {
    single: (name, reason) => t.errors.paste(name, reason),
    partial: (done, total, failed) =>
      t.directory.batchPartial.move(done, total, failed),
  },
  [BATCH_OPERATION.TRASH]: {
    single: (name, reason) => t.errors.delete(name, reason),
    partial: (done, total, failed) =>
      t.directory.batchPartial.trash(done, total, failed),
  },
  [BATCH_OPERATION.DELETE]: {
    single: (name, reason) => t.errors.delete(name, reason),
    partial: (done, total, failed) =>
      t.directory.batchPartial.delete(done, total, failed),
  },
  [BATCH_OPERATION.RESTORE]: {
    single: (name, reason) => t.errors.restore(name, reason),
    partial: (done, total, failed) =>
      t.directory.batchPartial.restore(done, total, failed),
  },
};
