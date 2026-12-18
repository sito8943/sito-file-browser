import type { ReactNode, UIEvent } from "react";
import type { useDrag } from "@use-gesture/react";

import { DirEntry } from "@/shared/models";

// One side column of the column view: an ancestor of the current folder, or the trailing column
// with the contents of the selected folder.
export type ColumnData = {
  dir: string;
  // Null while the listing loads.
  entries: DirEntry[] | null;
  // The entry drawn as the open step of the path (the next column's folder); null for none.
  highlight: string | null;
};

// The entry a column step selects. `isDir` tells whether it will open its own trailing column.
export type ColumnTarget = { path: string; isDir: boolean };

// A step in the column view: make `dir` the active column and select `target` in it (null for a
// click on the column's empty space).
export type ColumnPick = (dir: string, target: ColumnTarget | null) => void;

export type ColumnBrowserProps = {
  // The active column's folder (the app's current path).
  path: string;
  ancestors: ColumnData[];
  trailing: ColumnData | null;
  // Cached copy of the active folder, drawn in place of the listing while it loads.
  activePlaceholder: ColumnData | null;
  onPick: ColumnPick;
  // Double-click on a file in a side column.
  onOpenFile: (entry: DirEntry) => void;
  // Scroll of the active column (it scrolls on its own, not the whole entries area).
  onActiveScroll: (event: UIEvent<HTMLDivElement>) => void;
  // The active column's content: the regular listing, notices and loader.
  children: ReactNode;
};

export type ColumnPaneProps = {
  column: ColumnData;
  // Resized width in px; undefined keeps the default token width.
  width?: number;
  colorfulFileTypes: boolean;
  onPick: ColumnPick;
  onOpenFile: (entry: DirEntry) => void;
};

// Per-folder column widths in px (session only), keyed by the column's folder.
export type ColumnWidths = Record<string, number>;

// Measured at the start of a resize drag.
export type ColumnResizeSnapshot = { dir: string; width: number };

export type ColumnResizeHandleProps = {
  dir: string;
  // The useColumnPaneResize drag binder, called with the column's folder.
  bind: (dir: string) => ReturnType<ReturnType<typeof useDrag>>;
  onReset: (dir: string, all: boolean) => void;
};
