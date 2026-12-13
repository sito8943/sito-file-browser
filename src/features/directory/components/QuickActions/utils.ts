import type { QuickActionGroup, QuickActionItem } from "./types";

// Splits the Quick Bar slots into groups at each break (null), dropping empty groups so repeated
// or edge breaks never draw an empty pill or a double separator.
export const groupQuickActions = (
  items: readonly QuickActionItem[],
): QuickActionGroup[] => {
  const groups: QuickActionGroup[] = [];
  let current: QuickActionGroup | null = null;
  for (const item of items) {
    if (item === null) {
      current = null;
      continue;
    }
    if (!current) {
      current = { key: item.key, nodes: [] };
      groups.push(current);
    }
    current.nodes.push(item.node);
  }
  return groups;
};
