import type { NameConflict } from "@/shared/services/api";
import type { CONFLICT_CHOICE } from "./constants";

export type ConflictChoice =
  (typeof CONFLICT_CHOICE)[keyof typeof CONFLICT_CHOICE];

// The conflict being asked about, and where it stands in the batch (1-based).
export type ConflictQuestion = {
  conflict: NameConflict;
  position: number;
  total: number;
};

export type ConflictDialogProps = {
  // Null while there is nothing to ask.
  question: ConflictQuestion | null;
  onChoose: (choice: ConflictChoice, applyToAll: boolean) => void;
  // Cancels the whole operation.
  onClose: () => void;
};
