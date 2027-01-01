import { useEffect, useRef, type KeyboardEvent } from "react";

import { KEY } from "@/shared/constants";

// Inline rename for one entry: focuses the input and preselects the base name (without the
// extension) when editing starts, and commits on Enter / blur (cancels on Escape). A done-ref
// guards against the blur-after-Enter double fire. `onRename` resolves to false when the rename
// failed (e.g. the name is taken).
export const useInlineRename = (
  entryName: string,
  entryPath: string,
  renaming: boolean,
  onRename: (path: string, newName: string) => Promise<boolean>,
  onCancelRename: (path: string) => void,
) => {
  const renameInputRef = useRef<HTMLInputElement>(null);
  const renameDoneRef = useRef(false);
  const renamedRef = useRef(false);

  useEffect(() => {
    if (!renaming || !renameInputRef.current) return;
    renameDoneRef.current = false;
    const el = renameInputRef.current;
    el.focus();
    const dot = entryName.lastIndexOf(".");
    el.setSelectionRange(0, dot > 0 ? dot : entryName.length);
  }, [entryName, renaming]);

  // After a successful rename the field keeps showing the new name until the refreshed listing drops
  // this entry, so the old name doesn't flash back. Leave rename mode then: otherwise an entry that
  // gets the old path later (undo, paste) would open in rename mode.
  useEffect(
    () => () => {
      if (renamedRef.current) onCancelRename(entryPath);
    },
    [entryPath, onCancelRename],
  );

  const submitRename = async () => {
    if (renameDoneRef.current) return;
    renameDoneRef.current = true;
    const value = renameInputRef.current?.value.trim();
    if (!value || value === entryName) {
      onCancelRename(entryPath);
      return;
    }
    const renamed = await onRename(entryPath, value);
    const input = renameInputRef.current;
    if (renamed && input) {
      renamedRef.current = true;
      return;
    }
    // A failed rename leaves the entry in rename mode, so the field has to be usable again. With the
    // cursor still in it (Enter), let the user fix the name or press Escape. If focus went elsewhere
    // (blur) or the field is already gone, close it.
    if (input && document.activeElement === input)
      renameDoneRef.current = false;
    else onCancelRename(entryPath);
  };

  const cancelRename = () => {
    if (renameDoneRef.current) return;
    renameDoneRef.current = true;
    onCancelRename(entryPath);
  };

  const handleRenameKeyDown = (event: KeyboardEvent) => {
    event.stopPropagation();
    if (event.key === KEY.ENTER) submitRename();
    else if (event.key === KEY.ESCAPE) cancelRename();
  };

  return { renameInputRef, submitRename, cancelRename, handleRenameKeyDown };
};
