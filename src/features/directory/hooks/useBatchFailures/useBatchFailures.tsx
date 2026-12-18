import { useCallback, useState } from "react";

import { useStateContext } from "@/shared/providers/StateProvider";
import { useConfirm } from "@/shared/providers/ConfirmProvider";
import { notify, TOAST_TYPE } from "@/shared/toast";
import { USAGE_EVENT, useUsage } from "@/shared/usage";
import { t } from "@/lang";

import BatchFailureList from "../../components/BatchFailureList";

import type { BatchOperation, FailedBatch, OperationFailure } from "./types";
import { failureMessage } from "./utils";

// Failure reporting for batch file operations: one toast per batch (not one per file) and a
// persistent marker (the last failed batch) that the status bar shows until it is dismissed.
export const useBatchFailures = () => {
  const { clickableToasts } = useStateContext();
  const { confirm } = useConfirm();
  const { track } = useUsage();
  const [failedBatch, setFailedBatch] = useState<FailedBatch | null>(null);

  // The details dialog: every failed item with its reason. Dismiss clears the marker; Close
  // keeps it.
  const openDetails = useCallback(
    async (batch: FailedBatch) => {
      track(USAGE_EVENT.FILES.FAILURE_DETAILS);
      const dismissed = await confirm({
        title: t.directory.failedCount(batch.failures.length),
        message: failureMessage(batch),
        extra: <BatchFailureList failures={batch.failures} />,
        confirmLabel: t.common.dismiss,
        cancelLabel: t.common.close,
      });
      if (dismissed)
        setFailedBatch((current) => (current === batch ? null : current));
    },
    [confirm, track],
  );

  // Call once after a batch ends; does nothing when every item succeeded.
  const reportFailures = useCallback(
    (
      operation: BatchOperation,
      failures: OperationFailure[],
      total: number,
    ) => {
      if (!failures.length) return;
      const batch: FailedBatch = { operation, failures, total };
      setFailedBatch(batch);
      notify(
        failureMessage(batch),
        TOAST_TYPE.ERROR,
        clickableToasts ? () => openDetails(batch) : undefined,
      );
    },
    [clickableToasts, openDetails],
  );

  const showFailureDetails = useCallback(() => {
    if (failedBatch) openDetails(failedBatch);
  }, [failedBatch, openDetails]);

  return { failedBatch, reportFailures, showFailureDetails };
};
