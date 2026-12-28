import { basename, dirname } from "@/shared/utils";
import { SFTP_SCHEME } from "@/shared/constants";
import { t } from "@/lang";
import type { OnConflict, TransferOutcome } from "@/shared/services/api";
import type { FileSystemManager } from "@/shared/managers/FileSystemManager";
import type { HistoryEntry } from "../useHistory";
import { ON_CONFLICT, PROGRESS_LABELS } from "./constants";
import type {
  ProgressOperation,
  ReplacedItem,
  Transfer,
  TrashedItem,
} from "./types";

// Replace the final segment of a path with `newName`, keeping its parent folder. Handles both
// "/" and "\" separators.
export const withName = (path: string, newName: string) => {
  const sep = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
  return path.slice(0, sep + 1) + newName;
};

// Human label for a batch of targets in toasts: the quoted name for one, or the item count.
export const entryLabel = (targets: string[]) =>
  targets.length === 1
    ? `"${basename(targets[0])}"`
    : t.directory.items(targets.length);

export const toTransfer = (
  from: string,
  { dest, replacedInTrash }: TransferOutcome,
  onConflict: OnConflict,
): Transfer => ({
  from,
  to: dest,
  replaced:
    onConflict === ON_CONFLICT.REPLACE
      ? { inTrash: replacedInTrash }
      : undefined,
});

// Replacing an item on a server deletes it, so there is nothing to go back to.
export const isUndoable = ({ to, replaced }: Transfer) =>
  !replaced || !to.startsWith(SFTP_SCHEME);

// Bring the item a transfer replaced back from the Trash, once its name is free again. Resolves to
// its new path, or null when it can't be brought back (for example, the Trash was emptied).
const restoreReplaced = async (
  fs: FileSystemManager,
  { inTrash }: ReplacedItem,
) => {
  if (!inTrash) return null;
  try {
    return await fs.restoreTrashed(inTrash);
  } catch (err) {
    console.error(err);
    return null;
  }
};

// What a redo does about the name: replace again only when the item it replaced is back in its place.
// Otherwise anything there now is something the user was never asked about, so it is kept.
const redoConflict = (source: string, dest: string, restored: string | null) =>
  restored !== null &&
  dirname(restored) === dest &&
  basename(restored) === basename(source)
    ? ON_CONFLICT.REPLACE
    : ON_CONFLICT.KEEP_BOTH;

// Undo/redo for a move or a copy, item by item. `take` undoes one landed item and resolves to the
// path a redo starts from; `put` transfers it again. An item that replaced another one is taken away
// first, then the old one comes back. Each run recaptures the real paths, so a conflict-rename can't
// desync a later cycle.
const transferHistoryEntry = (
  transfers: Transfer[],
  label: string,
  fs: FileSystemManager,
  take: (landed: string, from: string) => Promise<string>,
  put: (
    source: string,
    dest: string,
    onConflict: OnConflict,
  ) => Promise<TransferOutcome>,
): HistoryEntry => {
  const items = transfers.map(({ from, to, replaced }) => ({
    from,
    dest: dirname(to),
    // Where the item is now.
    path: to,
    replaced,
    // Where the replaced item came back to, while undone.
    restored: null as string | null,
  }));
  return {
    label,
    undo: async () => {
      const notRestored: string[] = [];
      for (const item of items) {
        const landed = item.path;
        item.path = await take(landed, item.from);
        if (!item.replaced) continue;
        item.restored = await restoreReplaced(fs, item.replaced);
        if (item.restored === null) notRestored.push(landed);
      }
      return notRestored;
    },
    redo: async () => {
      for (const item of items) {
        const onConflict = redoConflict(item.path, item.dest, item.restored);
        const outcome = await put(item.path, item.dest, onConflict);
        const { to, replaced } = toTransfer(item.path, outcome, onConflict);
        item.path = to;
        item.replaced = replaced;
        item.restored = null;
      }
    },
  };
};

// Undo/redo for a move (paste-cut or drag-move): undo moves each item back to its original folder,
// redo moves it to the destination again.
export const moveHistoryEntry = (
  fs: FileSystemManager,
  transfers: Transfer[],
  label: string,
): HistoryEntry =>
  transferHistoryEntry(
    transfers,
    label,
    fs,
    async (landed, from) => (await fs.move(landed, dirname(from))).dest,
    (source, dest, onConflict) =>
      fs.move(source, dest, undefined, undefined, onConflict),
  );

// Undo/redo for a copy (paste-copy or drag-copy): undo trashes the created copies (reversible —
// they go to the Trash, not gone), redo re-copies the originals.
export const copyHistoryEntry = (
  fs: FileSystemManager,
  transfers: Transfer[],
  label: string,
): HistoryEntry =>
  transferHistoryEntry(
    transfers,
    label,
    fs,
    async (landed, from) => {
      await fs.trash(landed);
      return from;
    },
    (source, dest, onConflict) =>
      fs.copy(source, dest, undefined, undefined, onConflict),
  );

// Undo/redo for a trash (move-to-Trash): undo puts each item back via restoreTrashed, addressing
// it by its real location in the Trash; redo trashes the restored items again. When the platform
// doesn't tell that location, it is guessed as `trashDir/<name>` (`trashDir` is the user's ~/.Trash).
export const trashHistoryEntry = (
  fs: FileSystemManager,
  trashed: TrashedItem[],
  trashDir: string,
  label: string,
): HistoryEntry => {
  const locate = ({ from, inTrash }: TrashedItem) =>
    inTrash ?? `${trashDir}/${basename(from)}`;
  let paths = trashed.map(locate);
  let restored: string[] = [];
  return {
    label,
    undo: async () => {
      restored = [];
      const notRestored: string[] = [];
      for (const path of paths) {
        const dest = await fs.restoreTrashed(path);
        if (dest) restored.push(dest);
        else notRestored.push(path);
      }
      return notRestored;
    },
    redo: async () => {
      const next: string[] = [];
      for (const from of restored)
        next.push(locate({ from, inTrash: await fs.trash(from) }));
      paths = next;
    },
  };
};

// Undo/redo for a rename: swap the item's name between its old and new value in the same folder.
export const renameHistoryEntry = (
  fs: FileSystemManager,
  dir: string,
  oldName: string,
  newName: string,
  label: string,
): HistoryEntry => ({
  label,
  undo: async () => {
    await fs.rename(`${dir}/${newName}`, oldName);
    return [];
  },
  redo: async () => {
    await fs.rename(`${dir}/${oldName}`, newName);
  },
});

// Status-bar label for item `index` (0-based) of a batch of `total`: "Copying 3 of 10…", or the
// plain label for a single item.
export const progressLabel = (
  operation: ProgressOperation,
  index: number,
  total: number,
) => {
  const labels = PROGRESS_LABELS[operation];
  return total > 1 ? labels.counted(index + 1, total) : labels.plain();
};
