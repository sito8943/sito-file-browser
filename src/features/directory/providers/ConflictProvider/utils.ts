import {
  CONFLICT_CHOICE,
  type ConflictChoice,
} from "../../components/ConflictDialog";
import type { ConflictSession } from "./types";

// Record an answer, and with "apply to all" also give it to the conflicts that follow. One that can't
// be replaced is still asked about; the standing answer goes on after it.
export const answer = (
  { conflicts, choices, standing }: ConflictSession,
  choice: ConflictChoice,
  applyToAll: boolean,
): ConflictSession => {
  const next = [...choices, choice];
  const repeated = applyToAll ? choice : standing;
  while (repeated && next.length < conflicts.length) {
    const { canReplace } = conflicts[next.length];
    if (repeated === CONFLICT_CHOICE.REPLACE && !canReplace) break;
    next.push(repeated);
  }
  return { conflicts, choices: next, standing: repeated };
};
