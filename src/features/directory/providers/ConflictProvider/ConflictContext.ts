import { createContext, useContext } from "react";

import type { ConflictContextValue } from "./types";

// Default cancels if no provider is mounted (defensive; the app always mounts one).
const fallback: ConflictContextValue = { resolveConflicts: async () => null };

export const ConflictContext = createContext<ConflictContextValue>(fallback);

export const useConflicts = () => useContext(ConflictContext);
