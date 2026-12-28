import { useEffect, useRef, useState, type MouseEvent } from "react";

import Dialog from "@/shared/components/patterns/Dialog";
import DialogHeader from "@/shared/components/patterns/DialogHeader";
import DialogActions from "@/shared/components/patterns/DialogActions";
import Button, { BUTTON_VARIANT } from "@/shared/components/elements/Button";
import Checkbox from "@/shared/components/elements/Checkbox";
import { useStateContext } from "@/shared/providers/StateProvider";
import { KEY } from "@/shared/constants";
import { t } from "@/lang";

import "@/styles/components/ConflictDialog.css";

import { CONFLICT_CHOICE, CONFLICT_TITLE_ID } from "./constants";
import type { ConflictChoice, ConflictDialogProps } from "./types";
import { describeEntry } from "./utils";

// Asks what to do with an item whose name is already taken: skip it, replace the existing one or
// keep both. Enter keeps both, the choice that changes nothing; closing cancels the whole operation.
const ConflictDialog = ({
  question,
  onChoose,
  onClose,
}: ConflictDialogProps) => {
  const { dateFormat } = useStateContext();
  const keepBothRef = useRef<HTMLButtonElement>(null);
  const [applyToAll, setApplyToAll] = useState(false);

  // The last question stays on screen while the dialog fades out; a new one starts unchecked.
  const [shown, setShown] = useState(question);
  if (question && question !== shown) {
    setShown(question);
    setApplyToAll(false);
  }

  // After the dialog has set its own initial focus.
  useEffect(() => {
    if (!question) return;
    const frame = requestAnimationFrame(() => keepBothRef.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [question]);

  // Enter keeps both unless another button has the focus. A held key must not answer the next one.
  useEffect(() => {
    if (!question) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== KEY.ENTER) return;
      if (event.repeat) {
        event.preventDefault();
        return;
      }
      if (document.activeElement instanceof HTMLButtonElement) return;
      event.preventDefault();
      onChoose(CONFLICT_CHOICE.KEEP_BOTH, applyToAll);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [question, applyToAll, onChoose]);

  // The next question takes the place of this one, so a double-click would answer both.
  const chooseOnClick = (choice: ConflictChoice) => (event: MouseEvent) => {
    if (event.detail > 1) return;
    onChoose(choice, applyToAll);
  };

  if (!shown) return null;
  const { conflict, position, total } = shown;
  const { source, existing, canReplace } = conflict;
  const title =
    total > 1 ? t.conflict.titleCounted(position, total) : t.conflict.title;

  return (
    <Dialog
      visible={question !== null}
      title={title}
      onClose={onClose}
      className="conflict_modal"
      closeOnBackdropClick={false}
    >
      <DialogHeader
        title={title}
        titleId={CONFLICT_TITLE_ID}
        onClose={onClose}
      />

      <div className="conflict_body">
        <p className="conflict_message">{t.conflict.message(existing.name)}</p>
        <dl className="conflict_items">
          <dt>{t.conflict.existing}</dt>
          <dd title={existing.path}>{describeEntry(existing, dateFormat)}</dd>
          <dt>{t.conflict.incoming}</dt>
          <dd title={source.path}>{describeEntry(source, dateFormat)}</dd>
        </dl>
        <p className="conflict_note">
          {!canReplace
            ? t.conflict.cannotReplace
            : existing.metadata.isDir
              ? t.conflict.replaceFolderNote
              : t.conflict.replaceNote}
        </p>
        {position < total && (
          <label className="conflict_all">
            <Checkbox
              checked={applyToAll}
              onChange={(event) => setApplyToAll(event.target.checked)}
            />
            <span>{t.conflict.applyToAll(total - position)}</span>
          </label>
        )}
        <DialogActions>
          <Button onClick={chooseOnClick(CONFLICT_CHOICE.SKIP)}>
            {t.conflict.skip}
          </Button>
          {canReplace && (
            <Button onClick={chooseOnClick(CONFLICT_CHOICE.REPLACE)}>
              {t.conflict.replace}
            </Button>
          )}
          <Button
            ref={keepBothRef}
            variant={BUTTON_VARIANT.PRIMARY}
            onClick={chooseOnClick(CONFLICT_CHOICE.KEEP_BOTH)}
          >
            {t.conflict.keepBoth}
          </Button>
        </DialogActions>
      </div>
    </Dialog>
  );
};

export default ConflictDialog;
