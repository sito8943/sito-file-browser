import { useCallback, useMemo, useRef, useState, type ReactNode } from "react";

import type { NameConflict } from "@/shared/services/api";
import { useUsage } from "@/shared/usage";

import ConflictDialog, {
  type ConflictChoice,
  type ConflictQuestion,
} from "../../components/ConflictDialog";

import { ConflictContext } from "./ConflictContext";
import { CONFLICT_USAGE_EVENT } from "./constants";
import type { ConflictSession } from "./types";
import { answer } from "./utils";

// Promise-based "that name is taken" dialog, one question per conflict. Modelled on ConfirmProvider.
export const ConflictProvider = ({ children }: { children: ReactNode }) => {
  const { track } = useUsage();
  const [session, setSession] = useState<ConflictSession | null>(null);
  const resolverRef = useRef<
    ((choices: ConflictChoice[] | null) => void) | null
  >(null);

  const settle = useCallback((choices: ConflictChoice[] | null) => {
    setSession(null);
    resolverRef.current?.(choices);
    resolverRef.current = null;
  }, []);

  const resolveConflicts = useCallback(
    (conflicts: NameConflict[]) => {
      if (!conflicts.length) return Promise.resolve([]);
      return new Promise<ConflictChoice[] | null>((resolve) => {
        // Never leave an earlier operation waiting: it counts as cancelled.
        settle(null);
        resolverRef.current = resolve;
        setSession({ conflicts, choices: [], standing: null });
      });
    },
    [settle],
  );

  const choose = useCallback(
    (choice: ConflictChoice, applyToAll: boolean) => {
      if (!session) return;
      track(CONFLICT_USAGE_EVENT[choice]);
      const next = answer(session, choice, applyToAll);
      if (next.choices.length < next.conflicts.length) setSession(next);
      else settle(next.choices);
    },
    [session, settle, track],
  );

  const question = useMemo<ConflictQuestion | null>(() => {
    if (!session) return null;
    const index = session.choices.length;
    return {
      conflict: session.conflicts[index],
      position: index + 1,
      total: session.conflicts.length,
    };
  }, [session]);

  const value = useMemo(() => ({ resolveConflicts }), [resolveConflicts]);

  return (
    <ConflictContext.Provider value={value}>
      {children}
      <ConflictDialog
        question={question}
        onChoose={choose}
        onClose={() => settle(null)}
      />
    </ConflictContext.Provider>
  );
};
