import { t } from "@/lang";

import { BATCH_OPERATION } from "../useBatchFailures";

import type { ProgressLabels, ProgressOperation } from "./types";

// Status-bar progress text per batch operation: plain for one item, counted for several.
export const PROGRESS_LABELS: Record<ProgressOperation, ProgressLabels> = {
  [BATCH_OPERATION.COPY]: {
    plain: () => t.directory.copying,
    counted: (n, total) => t.directory.copyingCount(n, total),
  },
  [BATCH_OPERATION.MOVE]: {
    plain: () => t.directory.moving,
    counted: (n, total) => t.directory.movingCount(n, total),
  },
  [BATCH_OPERATION.TRASH]: {
    plain: () => t.directory.deleting,
    counted: (n, total) => t.directory.deletingCount(n, total),
  },
  [BATCH_OPERATION.DELETE]: {
    plain: () => t.directory.deletingPermanently,
    counted: (n, total) => t.directory.deletingPermanentlyCount(n, total),
  },
};

// What a copy or move does when its name is taken, as the backend knows it.
export const ON_CONFLICT = {
  KEEP_BOTH: "keepBoth",
  REPLACE: "replace",
} as const;
