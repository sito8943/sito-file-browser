import type { CSSProperties } from "react";

import { SFTP_SCHEME } from "@/shared/constants";
import { DirEntry } from "@/shared/models";

import { sortEntries, type Sort } from "../../sort";

import {
  COLUMN_PANE_MAX_WIDTH,
  COLUMN_PANE_MIN_WIDTH,
  COLUMN_PANE_WIDTH_STORAGE_KEY,
} from "./constants";

const stripTrailingSlashes = (path: string) => path.replace(/\/+$/, "");

// Two spellings of the same folder (`sftp://id/` vs `sftp://id`, `/a/` vs `/a`) compare equal.
export const sameDir = (a: string, b: string) =>
  stripTrailingSlashes(a) === stripTrailingSlashes(b);

// True when `path` is `root` or lies anywhere below it.
export const isWithinDir = (path: string, root: string) =>
  sameDir(path, root) ||
  stripTrailingSlashes(path).startsWith(`${stripTrailingSlashes(root)}/`);

// Column view needs a parent chain to draw: real POSIX folders and SFTP URLs have one. Volumes
// (""), Recents, Tags and Windows drive paths fall back to the list layout.
export const supportsColumns = (path: string) =>
  path.startsWith("/") || path.startsWith(SFTP_SCHEME);

// Every ancestor of `path`, root first, excluding `path` itself. SFTP ancestors keep their
// `sftp://<connection>` prefix: treated as POSIX, the URL would yield `/sftp:`-style local paths.
export const ancestorDirs = (path: string): string[] => {
  const remote = path.startsWith(SFTP_SCHEME);
  let prefix = "";
  let rest = path;
  if (remote) {
    const afterScheme = path.slice(SFTP_SCHEME.length);
    const separator = afterScheme.indexOf("/");
    prefix = `${SFTP_SCHEME}${separator === -1 ? afterScheme : afterScheme.slice(0, separator)}`;
    rest = separator === -1 ? "" : afterScheme.slice(separator);
  }
  const segments = rest.split("/").filter(Boolean);
  const dirs = [`${prefix}/`];
  let accumulated = prefix;
  for (const segment of segments.slice(0, -1)) {
    accumulated += `/${segment}`;
    dirs.push(accumulated);
  }
  // At the root itself there is nothing above it.
  return segments.length ? dirs : [];
};

// The entries a side column shows: the same hidden-file rule and sort as the active column, so
// the columns read as one listing.
export const visibleColumnEntries = (
  entries: DirEntry[],
  showHidden: boolean,
  sort: Sort,
) =>
  sortEntries(
    entries.filter((entry) => showHidden || !entry.name.startsWith(".")),
    sort,
  );

// Keep a dragged column width within the allowed range.
export const clampColumnWidth = (width: number) =>
  Math.min(COLUMN_PANE_MAX_WIDTH, Math.max(COLUMN_PANE_MIN_WIDTH, width));

// The stored all-columns width, or null when unset or unreadable.
export const readStoredColumnWidth = (): number | null => {
  const stored = Number(localStorage.getItem(COLUMN_PANE_WIDTH_STORAGE_KEY));
  return Number.isFinite(stored) && stored > 0
    ? clampColumnWidth(stored)
    : null;
};

// Inline style for a column: a resized width overrides the token through a custom property.
export const columnWidthStyle = (width: number | undefined) =>
  (width === undefined
    ? undefined
    : { "--column-pane-width": `${width}px` }) as CSSProperties | undefined;
