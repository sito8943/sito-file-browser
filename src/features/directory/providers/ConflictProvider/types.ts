import type { NameConflict } from "@/shared/services/api";
import type { ConflictChoice } from "../../components/ConflictDialog";

// The questions of one operation. `choices` holds the answers so far, in order, so its length is the
// index of the conflict being asked about.
export type ConflictSession = {
  conflicts: NameConflict[];
  choices: ConflictChoice[];
  // The last answer given with "apply to all".
  standing: ConflictChoice | null;
};

export type ConflictContextValue = {
  // Ask about each conflict; resolves to one choice per conflict, in the same order, or to null when
  // the user cancelled the whole operation.
  resolveConflicts: (
    conflicts: NameConflict[],
  ) => Promise<ConflictChoice[] | null>;
};
