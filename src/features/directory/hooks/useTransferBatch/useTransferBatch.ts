import { useCallback, useMemo, useRef, useState } from "react";

import { notify, TOAST_TYPE } from "@/shared/toast";
import { USAGE_EVENT, useUsage } from "@/shared/usage";
import { t } from "@/lang";

import {
  BATCH_OPERATION,
  toFailure,
  type OperationFailure,
} from "../useBatchFailures";
import type { Transfer } from "../useFileOperations/types";
import { progressLabel, toTransfer } from "../useFileOperations/utils";

import type {
  CancellableBatch,
  TransferBatchResult,
  TransferCancel,
  TransferItem,
  UseTransferBatchArgs,
} from "./types";
import { isTransferCancelled } from "./utils";

// Copies or moves a list of items one by one, with status-bar progress, and lets the user cancel:
// the current item is undone by the backend, the ones already done stay, the rest is not started.
export const useTransferBatch = ({ fs, setProgress }: UseTransferBatchArgs) => {
  const { track } = useUsage();
  const [batch, setBatch] = useState<CancellableBatch | null>(null);
  // Read by the running loop, which can't see later state updates.
  const cancelledIds = useRef(new Set<string>());

  const runTransfers = useCallback(
    async (
      items: TransferItem[],
      destDir: string,
      isCopy: boolean,
    ): Promise<TransferBatchResult> => {
      const id = crypto.randomUUID();
      const operation = isCopy ? BATCH_OPERATION.COPY : BATCH_OPERATION.MOVE;
      const transfers: Transfer[] = [];
      const failures: OperationFailure[] = [];
      const leftovers: string[] = [];
      let outsideLinks = 0;
      let cancelled = false;

      setBatch({ id, cancelling: false });
      try {
        for (const [index, item] of items.entries()) {
          if (cancelledIds.current.has(id)) {
            cancelled = true;
            break;
          }
          // "Copying 3 of 10…" for the item in flight, with its byte progress streamed from Rust.
          const label = progressLabel(operation, index, items.length);
          const { source, onConflict } = item;
          const onProgress = (p: { processed: number; total: number }) =>
            setProgress({ label, done: p.processed, total: p.total });
          setProgress({ label, done: 0, total: 0 });
          try {
            const outcome = isCopy
              ? await fs.copy(source, destDir, onProgress, id, onConflict)
              : await fs.move(source, destDir, onProgress, id, onConflict);
            transfers.push(toTransfer(source, outcome, onConflict));
            outsideLinks += outcome.outsideLinks;
            if (outcome.leftover) leftovers.push(outcome.leftover);
          } catch (err) {
            if (isTransferCancelled(err)) {
              cancelled = true;
              break;
            }
            failures.push(toFailure(source, err));
          }
        }
      } finally {
        cancelledIds.current.delete(id);
        setProgress(null);
        // Another batch may have started meanwhile; its button stays.
        setBatch((current) => (current?.id === id ? null : current));
      }
      return { transfers, outsideLinks, leftovers, failures, cancelled };
    },
    [fs, setProgress],
  );

  const cancelTransfer = useMemo<TransferCancel | null>(() => {
    if (!batch) return null;
    return {
      cancelling: batch.cancelling,
      onCancel: () => {
        if (batch.cancelling) return;
        track(USAGE_EVENT.FILES.TRANSFER_CANCEL);
        cancelledIds.current.add(batch.id);
        setBatch({ ...batch, cancelling: true });
        fs.cancelTransfer(batch.id).catch((err) =>
          notify(t.errors.cancelTransfer(String(err)), TOAST_TYPE.ERROR),
        );
      },
    };
  }, [batch, fs, track]);

  return { runTransfers, cancelTransfer };
};
