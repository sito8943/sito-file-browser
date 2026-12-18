import { basename } from "@/shared/utils";

import { BATCH_MESSAGES } from "./constants";
import type { FailedBatch, OperationFailure } from "./types";

// A caught error as a failure entry.
export const toFailure = (path: string, err: unknown): OperationFailure => ({
  path,
  reason: String(err),
});

// The one toast for a batch with failures: the exact error when the batch was a single item,
// otherwise "Copied 8 of 10 items. 2 items failed".
export const failureMessage = ({ operation, failures, total }: FailedBatch) => {
  const messages = BATCH_MESSAGES[operation];
  const [first] = failures;
  if (total === 1 && first)
    return messages.single(basename(first.path), first.reason);
  return messages.partial(total - failures.length, total, failures.length);
};
