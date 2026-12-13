import type { ReactNode } from "react";

import type { EntryAction, EntryActionContext } from "../../actions";

// One Quick Bar slot in display order: a control, or a break between groups.
export type QuickActionItem = { key: string; node: ReactNode } | null;

// A run of controls between separators. The mac style draws each run as one shared pill.
export type QuickActionGroup = { key: string; nodes: ReactNode[] };

export type QuickActionMenuProps = {
  action: EntryAction;
  ctx: EntryActionContext;
  label?: string;
};
