import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { DirEntry } from "@/shared/models";
import * as api from "@/shared/services/api";

import {
  ancestorDirs,
  isWithinDir,
  visibleColumnEntries,
  type ColumnData,
} from "../../components/ColumnBrowser";

import { defaultSortFor, isValidSort } from "../useDirectoryEntries/utils";

import { DIRS_KEY_SEPARATOR } from "./constants";
import type {
  ColumnListings,
  PendingTrailing,
  UseColumnViewArgs,
} from "./types";

// Side columns of the column view: one per ancestor of the active folder, plus the trailing column
// for the selected folder. The active column itself is the regular listing (DirectoryProvider).
//
// Like Finder, the strip is rooted where the column view started: switching to columns shows only
// the current folder, and columns pile up as the user steps deeper. Leaving that root's subtree
// (Up, Back, the sidebar, another tab) re-roots it at the new folder.
//
// Listings are kept while their folder stays on screen, so stepping deeper or back only reads the
// one new column; a folder that leaves the strip is dropped and read fresh when it returns. Each
// column is sorted by its own folder's saved sort, as it would be when active.
export const useColumnView = ({
  fs,
  path,
  columnView,
  enabled,
  trailingDir,
  contentPath,
  content,
  showHidden,
  sort,
}: UseColumnViewArgs) => {
  const [listings, setListings] = useState<ColumnListings>({});

  // Keep the active column's listing (and sort) in the cache. When the user steps deeper, the
  // folder they leave becomes a side column and renders from here, in the same order, instead of a
  // fresh read. Only once the listing is current: while a navigation loads, `sort` may already be
  // the new folder's. Adjusted during render: converges once the cache holds this exact pair.
  const cachedActive = listings[path];
  if (
    enabled &&
    contentPath === path &&
    (!cachedActive ||
      cachedActive.entries !== content ||
      cachedActive.sort !== sort)
  )
    setListings((prev) => ({ ...prev, [path]: { entries: content, sort } }));

  // A step selects its target only after the new folder loads (DirectoryProvider's reveal), and
  // the selection is cleared in between. Until then the expected trailing column stands in, so
  // it doesn't vanish and reappear. Dropped once the real one resolves or the user goes elsewhere.
  const [pending, setPending] = useState<PendingTrailing | null>(null);
  if (pending && (!enabled || pending.path !== path || trailingDir !== null))
    setPending(null);
  const expectTrailing = useCallback(
    (dir: string, trailing: string | null) =>
      setPending(trailing ? { path: dir, dir: trailing } : null),
    [],
  );

  // The strip's first column. Adjusted during render (React's "state from props" pattern) so the
  // re-rooted strip paints in the same pass as the navigation; null while the view is off, so the
  // next switch to columns roots at whatever folder is open then. A search or a virtual view only
  // pauses the columns (enabled false) and keeps the root.
  const [root, setRoot] = useState<string | null>(null);
  let nextRoot = root;
  if (!columnView) nextRoot = null;
  else if (enabled && (nextRoot === null || !isWithinDir(path, nextRoot)))
    nextRoot = path;
  if (nextRoot !== root) setRoot(nextRoot);

  // Latest listings for the read effect, without re-running it on every arrival.
  const listingsRef = useRef(listings);
  useEffect(() => {
    listingsRef.current = listings;
  }, [listings]);

  const stripRoot = nextRoot;
  const ancestors = useMemo(
    () =>
      enabled && stripRoot !== null
        ? ancestorDirs(path).filter((dir) => isWithinDir(dir, stripRoot))
        : [],
    [enabled, path, stripRoot],
  );
  const trailing = enabled
    ? (trailingDir ??
      (pending && pending.path === path && trailingDir === null
        ? pending.dir
        : null))
    : null;
  // The active folder first (kept in the cache, never read here), then the side columns to read.
  const dirsKey = enabled
    ? [path, ...ancestors, ...(trailing ? [trailing] : [])].join(
        DIRS_KEY_SEPARATOR,
      )
    : "";

  useEffect(() => {
    if (!dirsKey) return;
    let cancelled = false;
    const keep = dirsKey.split(DIRS_KEY_SEPARATOR);
    for (const dir of keep.slice(1)) {
      if (listingsRef.current[dir]) continue;
      // A folder that can't be read (permissions, a dropped SFTP session) shows as an empty
      // column: the active listing already reports load errors for the folder that matters.
      Promise.all([
        fs.readDirectory(dir).catch((): DirEntry[] => []),
        api.getFolderSort(dir).catch(() => null),
      ]).then(([entries, saved]) => {
        if (cancelled) return;
        const folderSort = isValidSort(saved) ? saved : defaultSortFor(dir);
        setListings((prev) => {
          // Drop folders that left the strip, so they're read fresh if they come back.
          const next: ColumnListings = {};
          for (const kept of keep) if (prev[kept]) next[kept] = prev[kept];
          next[dir] = { entries, sort: folderSort };
          return next;
        });
      });
    }
    return () => {
      cancelled = true;
    };
  }, [fs, dirsKey]);

  const ancestorColumns = useMemo<ColumnData[]>(() => {
    const chain = [...ancestors, path];
    return ancestors.map((dir, index) => ({
      dir,
      entries: listings[dir]
        ? visibleColumnEntries(
            listings[dir].entries,
            showHidden,
            listings[dir].sort,
          )
        : null,
      highlight: chain[index + 1],
    }));
  }, [ancestors, path, listings, showHidden]);

  const trailingColumn = useMemo<ColumnData | null>(
    () =>
      trailing
        ? {
            dir: trailing,
            entries: listings[trailing]
              ? visibleColumnEntries(
                  listings[trailing].entries,
                  showHidden,
                  listings[trailing].sort,
                )
              : null,
            highlight: null,
          }
        : null,
    [trailing, listings, showHidden],
  );

  // While the active folder loads through the app's loader, its listing is often already here (it
  // was the trailing or an ancestor column a moment ago). Drawing that copy, with the entry being
  // selected already highlighted, keeps the column from blanking out for the length of the read.
  const loadingActive = enabled && contentPath !== path;
  const activePlaceholder = useMemo<ColumnData | null>(
    () =>
      loadingActive && listings[path]
        ? {
            dir: path,
            entries: visibleColumnEntries(
              listings[path].entries,
              showHidden,
              listings[path].sort,
            ),
            highlight: pending && pending.path === path ? pending.dir : null,
          }
        : null,
    [loadingActive, listings, path, showHidden, pending],
  );

  return {
    ancestors: ancestorColumns,
    trailing: trailingColumn,
    activePlaceholder,
    expectTrailing,
  };
};
