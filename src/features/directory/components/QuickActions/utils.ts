import { ACTION_SEPARATOR } from "../../actions";

import { CUSTOM_ACTION_KEY_PREFIX } from "./constants";
import type { QuickActionGroup, QuickActionItem } from "./types";

// Slot key of a user-defined action, and back (null for a built-in action's key).
export const customActionKey = (id: string) =>
  `${CUSTOM_ACTION_KEY_PREFIX}${id}`;
export const customActionIdOf = (key: string) =>
  key.startsWith(CUSTOM_ACTION_KEY_PREFIX)
    ? key.slice(CUSTOM_ACTION_KEY_PREFIX.length)
    : null;

// Slots without the given keys, with breaks collapsed (none leading, trailing or doubled).
export const omitSlots = (
  items: readonly QuickActionItem[],
  omit: readonly string[],
): QuickActionItem[] => {
  const rest: QuickActionItem[] = [];
  for (const item of items) {
    if (item && omit.includes(item.key)) continue;
    if (item === null && (rest.length === 0 || rest[rest.length - 1] === null))
      continue;
    rest.push(item);
  }
  if (rest[rest.length - 1] === null) rest.pop();
  return rest;
};

// The overflow menu's contents for slots that did not fit: built-in action ids (breaks become
// separators) and the user-defined action ids, which the entry menu appends after them.
export const overflowMenuIds = (items: readonly QuickActionItem[]) => {
  const actionIds: string[] = [];
  const customIds: string[] = [];
  for (const item of items) {
    if (item === null) {
      actionIds.push(ACTION_SEPARATOR);
      continue;
    }
    const customId = customActionIdOf(item.key);
    if (customId) customIds.push(customId);
    else actionIds.push(item.key);
  }
  return { actionIds, customIds };
};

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
