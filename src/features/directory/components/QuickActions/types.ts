import type { ReactNode } from "react";

import type { EntryAction, EntryActionContext } from "../../actions";

// One Quick Bar slot in display order: a control, or a break between groups.
export type QuickActionItem = { key: string; node: ReactNode } | null;

// A run of controls between separators. The mac style draws each run as one shared pill.
export type QuickActionGroup = { key: string; nodes: ReactNode[] };

export type QuickActionsProps = {
  // The Windows command bar's View menu (owned by the navigation feature); see CommandBar.
  viewMenu?: ReactNode;
};

export type QuickActionMenuProps = {
  action: EntryAction;
  ctx: EntryActionContext;
  label?: string;
};

// Windows command bar (see CommandBar): built from the same contexts and resolved ids as the
// Quick Bar, laid out like File Explorer's.
export type CommandBarProps = {
  // Targets the selection, or the folder being viewed when nothing is selected.
  ctx: EntryActionContext;
  // Always the folder being viewed (New and Sort act on it).
  folderCtx: EntryActionContext;
  hasSelection: boolean;
  inTrash: boolean;
  // The visible actions in layout order, separators included, without Sort.
  actionIds: string[];
  selectedIDs: string[];
  // Rendered after Sort (the View menu, owned by the navigation feature).
  viewMenu?: ReactNode;
  // Every Quick Bar slot in display order (null = group break), custom actions included. Those
  // not already in the bar are shown after View while they fit; the rest go to the "…" menu.
  items: QuickActionItem[];
};
