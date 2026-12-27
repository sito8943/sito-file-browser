import { useCallback, useState } from "react";
import { homeDir, join } from "@tauri-apps/api/path";

import { useStateContext } from "@/shared/providers/StateProvider";
import { useConfirm } from "@/shared/providers/ConfirmProvider";
import { useFolderPicker } from "@/shared/providers/FolderPickerProvider";
import {
  compressEntries,
  extractArchive,
  copyFilesToClipboard,
} from "@/shared/services/api";
import { notify, TOAST_TYPE } from "@/shared/toast";
import { basename, dirname } from "@/shared/utils";
import { TRASH_DIR_NAME, SFTP_SCHEME } from "@/shared/constants";
import { t } from "@/lang";
import { USAGE_EVENT, useUsage } from "@/shared/usage";
import { CLIPBOARD_MODE } from "@/features/directory/constants";

import { useHistory } from "../useHistory";
import {
  BATCH_OPERATION,
  toFailure,
  useBatchFailures,
  type OperationFailure,
} from "../useBatchFailures";

import {
  withName,
  entryLabel,
  progressLabel,
  moveHistoryEntry,
  copyHistoryEntry,
  trashHistoryEntry,
  renameHistoryEntry,
} from "./utils";
import type {
  Clipboard,
  OperationProgress,
  Transfer,
  UseFileOperationsArgs,
} from "./types";

// Core filesystem operations on a list of paths, shared by the context menu and the
// keyboard shortcuts. Owns the internal copy/cut clipboard and the batch progress.
export const useFileOperations = ({
  path,
  refreshDir,
  setSelectedIDs,
  revealEntries,
}: UseFileOperationsArgs) => {
  const { fs, clickableToasts, confirmDelete } = useStateContext();
  const { track } = useUsage();
  const { confirm } = useConfirm();
  const { pickFolder } = useFolderPicker();
  const [clipboard, setClipboard] = useState<Clipboard>(null);
  const {
    record,
    undo: undoHistory,
    redo: redoHistory,
    canUndo,
    canRedo,
  } = useHistory();

  // The onAction for a clickable "jump to the file" toast — or undefined when the setting is off,
  // which leaves the toast a plain (dismiss-only) notification.
  const revealAction = useCallback(
    (destDir: string, paths: string[]) =>
      clickableToasts ? () => revealEntries(destDir, paths) : undefined,
    [clickableToasts, revealEntries],
  );
  // The current batch operation (copy/move/delete) so the status bar can show a progress bar.
  const [progress, setProgress] = useState<OperationProgress | null>(null);
  // One toast per failed batch plus the status-bar marker (WI-2, plans/ui-states.md).
  const { failedBatch, reportFailures, showFailureDetails } =
    useBatchFailures();

  // All wrapped in useCallback so they're stable props for memoized entry rows.
  const copy = useCallback((targets: string[]) => {
    if (!targets.length || !targets[0]) return;
    setClipboard({ paths: targets, mode: CLIPBOARD_MODE.COPY });
    // Mirror to the OS clipboard (Finder-style) so the selection can also be pasted into other
    // apps and text fields. Best-effort: a failure here must not break the in-app copy.
    copyFilesToClipboard(targets).catch(() => {});
    notify(t.directory.copied(entryLabel(targets)), TOAST_TYPE.SUCCESS);
  }, []);

  const cut = useCallback((targets: string[]) => {
    if (!targets.length || !targets[0]) return;
    setClipboard({ paths: targets, mode: CLIPBOARD_MODE.CUT });
    notify(t.directory.cut(entryLabel(targets)), TOAST_TYPE.SUCCESS);
  }, []);

  // Copy the targets' filesystem path(s) to the OS clipboard (one per line), for pasting into a
  // terminal or another app. Distinct from `copy`, which stages entries in the internal clipboard.
  const copyPath = useCallback((targets: string[]) => {
    if (!targets.length || !targets[0]) return;
    navigator.clipboard.writeText(targets.join("\n"));
    notify(t.directory.pathCopied(targets.length), TOAST_TYPE.SUCCESS);
  }, []);

  // Trash (reversible) or permanent delete, sharing the confirm + progress + error handling.
  const deleteTargets = useCallback(
    async (targets: string[], permanent: boolean) => {
      if (!targets.length || !targets[0]) return;

      const label = entryLabel(targets);
      // Remote (SFTP) delete is permanent — there's no server-side Trash — so it behaves like a
      // permanent delete for the confirm/history/toast below, and the actual removal goes through
      // fs.trash (delete_entry routes it to sftp remove). A selection is uniformly one filesystem.
      const remote = targets[0].startsWith(SFTP_SCHEME);
      // Trash confirmation is opt-out via the setting; permanent AND remote deletes (irreversible)
      // always ask, regardless of the setting.
      if (permanent || remote || confirmDelete) {
        const confirmed = await confirm({
          title: t.directory.deleteTitle,
          message: permanent
            ? t.directory.confirmDeletePermanently(label)
            : remote
              ? t.directory.confirmDeleteRemote(label)
              : t.directory.confirmDelete(label),
          destructive: true,
        });
        if (!confirmed) return;
      }

      const progressOperation = permanent
        ? BATCH_OPERATION.DELETE
        : BATCH_OPERATION.TRASH;
      setProgress({
        label: progressLabel(progressOperation, 0, targets.length),
        done: 0,
        total: targets.length,
      });
      const failures: OperationFailure[] = [];
      // The items that actually reached the Trash — the ones a trash undo can put back.
      const trashed: string[] = [];
      try {
        for (const [index, target] of targets.entries()) {
          setProgress(
            (prev) =>
              prev && {
                ...prev,
                label: progressLabel(progressOperation, index, targets.length),
              },
          );
          try {
            await (permanent ? fs.deletePermanently(target) : fs.trash(target));
            // Remote removals don't reach any Trash, so they're not put-back-able.
            if (!permanent && !remote) trashed.push(target);
          } catch (err) {
            failures.push(toFailure(target, err));
          }
          setProgress((prev) => prev && { ...prev, done: prev.done + 1 });
        }
      } finally {
        setProgress(null);
      }
      reportFailures(
        permanent || remote ? BATCH_OPERATION.DELETE : BATCH_OPERATION.TRASH,
        failures,
        targets.length,
      );

      // A trash is reversible (put-back); a permanent delete is not, so it's never recorded.
      if (trashed.length) {
        const trashDir = await join(await homeDir(), TRASH_DIR_NAME);
        record(trashHistoryEntry(fs, trashed, trashDir, entryLabel(trashed)));
      }

      if (!failures.length)
        // Trashing offers a click to open the Trash; a permanent delete has nowhere to go.
        notify(
          permanent || remote
            ? t.directory.deleted(label)
            : t.directory.trashed(label),
          TOAST_TYPE.SUCCESS,
          permanent || remote || !clickableToasts
            ? undefined
            : async () =>
                revealEntries(await join(await homeDir(), TRASH_DIR_NAME), []),
        );

      setSelectedIDs([]);
      refreshDir();
    },
    [
      fs,
      refreshDir,
      setSelectedIDs,
      revealEntries,
      clickableToasts,
      record,
      confirm,
      confirmDelete,
      reportFailures,
    ],
  );

  const remove = useCallback(
    (targets: string[]) => deleteTargets(targets, false),
    [deleteTargets],
  );

  const removePermanently = useCallback(
    (targets: string[]) => deleteTargets(targets, true),
    [deleteTargets],
  );

  // Restore trashed items: each to its recorded original location, or — for items we have no
  // record of — to one folder the user picks. Mirrors Finder's "Put Back" as closely as the OS
  // lets us (macOS doesn't expose its own put-back data).
  const restore = useCallback(
    async (targets: string[]) => {
      if (!targets.length || !targets[0]) return;

      const unresolved: string[] = [];
      const failures: OperationFailure[] = [];
      // Where each item landed, so the toast can jump there and select them.
      const restoredPaths: string[] = [];
      for (const target of targets) {
        try {
          const dest = await fs.restoreTrashed(target);
          if (dest) restoredPaths.push(dest);
          else unresolved.push(target);
        } catch (err) {
          failures.push(toFailure(target, err));
        }
      }

      if (unresolved.length) {
        const dir = await pickFolder();
        if (typeof dir === "string") {
          for (const target of unresolved) {
            try {
              restoredPaths.push(await fs.move(target, dir));
            } catch (err) {
              failures.push(toFailure(target, err));
            }
          }
        }
      }

      reportFailures(BATCH_OPERATION.RESTORE, failures, targets.length);
      // A partial restore is covered by the failure summary; the success toast is for a clean one.
      if (restoredPaths.length && !failures.length) {
        // Jump to where the first item landed and select those restored into that folder.
        const destDir = dirname(restoredPaths[0]);
        notify(
          t.directory.restored(entryLabel(targets)),
          TOAST_TYPE.SUCCESS,
          revealAction(destDir, restoredPaths),
        );
      }
      setSelectedIDs([]);
      refreshDir();
    },
    [fs, refreshDir, setSelectedIDs, revealAction, pickFolder, reportFailures],
  );

  const paste = useCallback(async () => {
    if (!clipboard || path === "") return;

    const isCopy = clipboard.mode === CLIPBOARD_MODE.COPY;
    // A cut item pasted back into its own folder stays as it is: nothing to move, announce or undo.
    const sources = isCopy
      ? clipboard.paths
      : clipboard.paths.filter((source) => dirname(source) !== path);
    if (!sources.length) {
      setClipboard(null);
      return;
    }

    const label = entryLabel(sources);
    const operation = isCopy ? BATCH_OPERATION.COPY : BATCH_OPERATION.MOVE;
    // "Copying 3 of 10…" for the item in flight; updated before each item.
    let currentLabel = progressLabel(operation, 0, sources.length);
    // Byte progress streamed from Rust for the item being copied/moved (one item at a time).
    const onProgress = (p: { processed: number; total: number }) =>
      setProgress({ label: currentLabel, done: p.processed, total: p.total });

    setProgress({ label: currentLabel, done: 0, total: 0 });
    const failures: OperationFailure[] = [];
    // Source → real destination (conflict-renamed if needed), for the reveal toast and undo.
    const transfers: Transfer[] = [];
    try {
      for (const [index, source] of sources.entries()) {
        currentLabel = progressLabel(operation, index, sources.length);
        setProgress({ label: currentLabel, done: 0, total: 0 });
        try {
          const to = isCopy
            ? await fs.copy(source, path, onProgress)
            : await fs.move(source, path, onProgress);
          transfers.push({ from: source, to });
        } catch (err) {
          failures.push(toFailure(source, err));
        }
      }
    } finally {
      setProgress(null);
    }
    reportFailures(operation, failures, sources.length);

    if (transfers.length)
      record(
        isCopy
          ? copyHistoryEntry(fs, transfers, path, label)
          : moveHistoryEntry(fs, transfers, label),
      );

    if (!failures.length) {
      // Files land in the current folder; the toast jumps here and selects them.
      notify(
        isCopy ? t.directory.pasted(label) : t.directory.moved(label),
        TOAST_TYPE.SUCCESS,
        revealAction(
          path,
          transfers.map((tr) => tr.to),
        ),
      );
    }

    if (clipboard.mode === CLIPBOARD_MODE.CUT) setClipboard(null);
    setSelectedIDs([]);
    refreshDir();
  }, [
    clipboard,
    path,
    fs,
    refreshDir,
    setSelectedIDs,
    revealAction,
    record,
    reportFailures,
  ]);

  // Transfer (move or copy) a set of entries into a destination folder (drag-and-drop). Unlike
  // paste it takes an explicit destination rather than the current folder, and skips no-op /
  // invalid transfers (an entry already in dest, or a folder dropped onto itself or a descendant).
  const transferTo = useCallback(
    async (sources: string[], destDir: string, isCopy: boolean) => {
      const valid = sources.filter((src) => {
        if (!src) return false;
        if (dirname(src) === destDir) return false; // already there
        if (destDir === src || destDir.startsWith(`${src}/`)) return false; // into self/descendant
        return true;
      });
      if (!valid.length) return;

      const label = entryLabel(valid);
      const operation = isCopy ? BATCH_OPERATION.COPY : BATCH_OPERATION.MOVE;
      // "Copying 3 of 10…" for the item in flight; updated before each item.
      let currentLabel = progressLabel(operation, 0, valid.length);
      const onProgress = (p: { processed: number; total: number }) =>
        setProgress({
          label: currentLabel,
          done: p.processed,
          total: p.total,
        });

      setProgress({ label: currentLabel, done: 0, total: 0 });
      const failures: OperationFailure[] = [];
      // Source → real destination (conflict-renamed if needed), for the reveal toast and undo.
      const transfers: Transfer[] = [];
      try {
        for (const [index, source] of valid.entries()) {
          currentLabel = progressLabel(operation, index, valid.length);
          setProgress({ label: currentLabel, done: 0, total: 0 });
          try {
            const to = isCopy
              ? await fs.copy(source, destDir, onProgress)
              : await fs.move(source, destDir, onProgress);
            transfers.push({ from: source, to });
          } catch (err) {
            failures.push(toFailure(source, err));
          }
        }
      } finally {
        setProgress(null);
      }
      reportFailures(operation, failures, valid.length);

      if (transfers.length)
        record(
          isCopy
            ? copyHistoryEntry(fs, transfers, destDir, label)
            : moveHistoryEntry(fs, transfers, label),
        );

      if (!failures.length) {
        // The toast jumps to the destination folder and selects what landed there.
        notify(
          isCopy ? t.directory.pasted(label) : t.directory.moved(label),
          TOAST_TYPE.SUCCESS,
          revealAction(
            destDir,
            transfers.map((tr) => tr.to),
          ),
        );
      }
      setSelectedIDs([]);
      refreshDir();
    },
    [fs, refreshDir, setSelectedIDs, revealAction, record, reportFailures],
  );

  const moveTo = useCallback(
    (sources: string[], destDir: string) => transferTo(sources, destDir, false),
    [transferTo],
  );

  const copyTo = useCallback(
    (sources: string[], destDir: string) => transferTo(sources, destDir, true),
    [transferTo],
  );

  // Compress the targets into an archive in their own folder. The status-bar progress bar covers
  // the in-progress state (streamed byte progress), so there's no start toast — only the clickable
  // success toast, which reveals + selects the created archive.
  const compress = useCallback(
    async (
      targets: string[],
      options: { name: string; level: number; password?: string },
    ) => {
      if (!targets.length || !targets[0]) return;
      const destDir = dirname(targets[0]);
      const label = t.archive.compressing;
      const onProgress = (p: { processed: number; total: number }) =>
        setProgress({ label, done: p.processed, total: p.total });

      setProgress({ label, done: 0, total: 0 });
      try {
        const out = await compressEntries(
          targets,
          destDir,
          options.name,
          options.level,
          options.password,
          onProgress,
        );
        notify(
          t.archive.compressed(basename(out)),
          TOAST_TYPE.SUCCESS,
          revealAction(destDir, [out]),
        );
      } catch (err) {
        notify(t.archive.compressError(String(err)), TOAST_TYPE.ERROR);
      } finally {
        setProgress(null);
      }
      refreshDir();
    },
    [refreshDir, revealAction],
  );

  // Extract an archive beside it, then reveal + select the output. `intoSubfolder` picks "Extract to
  // Folder" (wrap in a subfolder) vs "Extract Here" (top-level entries loose in the folder). Same
  // progress/toast model as compress; the toast reveals the created top-level entries.
  const extract = useCallback(
    async (archivePath: string, password?: string, intoSubfolder = false) => {
      if (!archivePath) return;
      const destDir = dirname(archivePath);
      const label = t.archive.extracting;
      const onProgress = (p: { processed: number; total: number }) =>
        setProgress({ label, done: p.processed, total: p.total });

      setProgress({ label, done: 0, total: 0 });
      try {
        const outputs = await extractArchive(
          archivePath,
          destDir,
          password,
          intoSubfolder,
          onProgress,
        );
        const message =
          outputs.length === 1
            ? t.archive.extracted(basename(outputs[0]))
            : t.archive.extractedMany(outputs.length);
        notify(message, TOAST_TYPE.SUCCESS, revealAction(destDir, outputs));
      } catch (err) {
        notify(t.archive.extractError(String(err)), TOAST_TYPE.ERROR);
      } finally {
        setProgress(null);
      }
      refreshDir();
    },
    [refreshDir, revealAction],
  );

  const rename = useCallback(
    async (targetPath: string, newName: string) => {
      try {
        await fs.rename(targetPath, newName);
        track(USAGE_EVENT.FILES.RENAME);
        notify(t.directory.renamed(newName), TOAST_TYPE.SUCCESS);
        record(
          renameHistoryEntry(
            fs,
            dirname(targetPath),
            basename(targetPath),
            newName,
            `"${newName}"`,
          ),
        );
        // Keep the renamed entry selected: its path changed (same folder, new name), so
        // re-select it by the new path once the listing refreshes below.
        setSelectedIDs([withName(targetPath, newName)]);
      } catch (err) {
        notify(t.errors.rename(String(err)), TOAST_TYPE.ERROR);
      }
      refreshDir();
    },
    [fs, refreshDir, setSelectedIDs, record, track],
  );

  // Reverse / replay the last reversible action (Cmd/Ctrl+Z, Cmd/Ctrl+Shift+Z). The history
  // entry does the filesystem work; here we surface the result and refresh the current folder
  // (the change may be in another folder, which the directory watcher picks up on its own).
  const undo = useCallback(async () => {
    try {
      const entry = await undoHistory();
      if (entry) notify(t.directory.undone(entry.label), TOAST_TYPE.SUCCESS);
    } catch (err) {
      notify(t.errors.undo(String(err)), TOAST_TYPE.ERROR);
    }
    setSelectedIDs([]);
    refreshDir();
  }, [undoHistory, refreshDir, setSelectedIDs]);

  const redo = useCallback(async () => {
    try {
      const entry = await redoHistory();
      if (entry) notify(t.directory.redone(entry.label), TOAST_TYPE.SUCCESS);
    } catch (err) {
      notify(t.errors.redo(String(err)), TOAST_TYPE.ERROR);
    }
    setSelectedIDs([]);
    refreshDir();
  }, [redoHistory, refreshDir, setSelectedIDs]);

  return {
    clipboard,
    copy,
    copyPath,
    cut,
    remove,
    removePermanently,
    restore,
    paste,
    moveTo,
    copyTo,
    compress,
    extract,
    rename,
    undo,
    redo,
    canUndo,
    canRedo,
    progress,
    failedBatch,
    showFailureDetails,
  };
};
