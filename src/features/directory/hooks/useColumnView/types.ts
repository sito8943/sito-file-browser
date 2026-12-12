import type { FileSystemManager } from "@/shared/managers/FileSystemManager";
import { DirEntry } from "@/shared/models";

import type { Sort } from "../../sort";

export type UseColumnViewArgs = {
  fs: FileSystemManager;
  // The active column's folder.
  path: string;
  // The user picked the column view (even where it can't apply right now).
  columnView: boolean;
  // Columns are drawn: column view on a real folder, outside a search. False reads nothing.
  enabled: boolean;
  // The single selected folder whose contents fill the trailing column; null for none.
  trailingDir: string | null;
  // The loaded listing of the active column and the folder it belongs to (it lags `path` while a
  // navigation loads). Seeds the cache, so the folder just left shows at once as a side column.
  contentPath: string | null;
  content: DirEntry[];
  showHidden: boolean;
  // The active column's sort (seeded into the cache with its listing).
  sort: Sort;
};

// A folder's raw listing with its own saved sort, so a column keeps the order it has as the
// active column instead of re-sorting with whichever folder is active now.
export type ColumnListing = { entries: DirEntry[]; sort: Sort };

// Listings by folder; a folder is absent until its read resolves.
export type ColumnListings = Record<string, ColumnListing>;

// The trailing column a step is about to open: `dir`, once `path` has loaded and selected it.
export type PendingTrailing = { path: string; dir: string };
