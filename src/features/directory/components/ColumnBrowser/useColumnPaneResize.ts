import { useCallback, useEffect, useState, type RefObject } from "react";
import { useDrag } from "@use-gesture/react";

import { USAGE_EVENT, useUsage } from "@/shared/usage";

import {
  COLUMN_DIR_ATTRIBUTE,
  COLUMN_PANE_WIDTH_STORAGE_KEY,
} from "./constants";
import type { ColumnResizeSnapshot, ColumnWidths } from "./types";
import { clampColumnWidth, readStoredColumnWidth } from "./utils";

// Drag the right edge of a column to widen or narrow it (Finder-style). A plain drag resizes that
// column for the session; Option/Alt+drag resizes every column and is remembered. Double-click the
// edge to reset the column (Option/Alt: reset every column to the default width).
export const useColumnPaneResize = (
  stripRef: RefObject<HTMLDivElement | null>,
) => {
  const { track } = useUsage();
  const [sharedWidth, setSharedWidth] = useState<number | null>(
    readStoredColumnWidth,
  );
  const [widths, setWidths] = useState<ColumnWidths>({});
  const [resizing, setResizing] = useState(false);

  useEffect(() => {
    if (sharedWidth === null)
      localStorage.removeItem(COLUMN_PANE_WIDTH_STORAGE_KEY);
    else
      localStorage.setItem(COLUMN_PANE_WIDTH_STORAGE_KEY, String(sharedWidth));
  }, [sharedWidth]);

  const widthOf = useCallback(
    (dir: string) => widths[dir] ?? sharedWidth ?? undefined,
    [widths, sharedWidth],
  );

  // The column element for `dir`, compared through the dataset so any folder name is safe.
  const findColumn = useCallback(
    (dir: string) =>
      Array.from(
        stripRef.current?.querySelectorAll<HTMLElement>(
          `[${COLUMN_DIR_ATTRIBUTE}]`,
        ) ?? [],
      ).find((element) => element.getAttribute(COLUMN_DIR_ATTRIBUTE) === dir),
    [stripRef],
  );

  const bindResize = useDrag(
    ({
      args: [dirArg],
      movement: [mx],
      first,
      last,
      memo,
      tap,
      event,
      altKey,
    }) => {
      if (tap) return memo;

      let base = memo as ColumnResizeSnapshot | undefined;
      if (first || !base) {
        const dir = dirArg as string;
        const column = findColumn(dir);
        if (!column) return memo;
        base = { dir, width: column.getBoundingClientRect().width };
      }

      const next = clampColumnWidth(base.width + mx);
      if (altKey) {
        setSharedWidth(next);
        setWidths({});
      } else {
        const { dir } = base;
        setWidths((current) => ({ ...current, [dir]: next }));
      }

      setResizing(!last);
      if (last && mx !== 0) track(USAGE_EVENT.VIEW.COLUMN_RESIZE);
      event.preventDefault();
      event.stopPropagation();
      window.getSelection?.()?.removeAllRanges();
      return base;
    },
    { axis: "x", filterTaps: true, pointer: { keys: false } },
  );

  const resetWidth = useCallback((dir: string, all: boolean) => {
    if (all) {
      setSharedWidth(null);
      setWidths({});
      return;
    }
    setWidths((current) => {
      const next = { ...current };
      delete next[dir];
      return next;
    });
  }, []);

  return { widthOf, bindResize, resetWidth, resizing };
};
