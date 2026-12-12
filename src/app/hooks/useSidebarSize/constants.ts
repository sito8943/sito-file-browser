import { SIDEBAR_SIZE } from "@/shared/constants";

// Values the backend may report; anything else falls back to medium.
export const KNOWN_SIDEBAR_SIZES: ReadonlySet<string> = new Set(
  Object.values(SIDEBAR_SIZE),
);
