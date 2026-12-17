import { resolveActionIcon } from "../../actions";
import MenuButton from "../MenuButton";

import type { QuickActionMenuProps } from "./types";

// Quick Bar button for an action whose choices live in a context-menu submenu (Sort By today).
// It renders those same descriptor-owned choices as a flat anchored menu instead of duplicating
// their labels, checked state, or behavior.
const QuickActionMenu = ({ action, ctx, label }: QuickActionMenuProps) => (
  <MenuButton
    icon={resolveActionIcon(action, ctx)}
    name={label ? `${action.label()}: ${label}` : action.label()}
    label={label}
    items={action.submenu?.(ctx) ?? []}
    disabled={action.isEnabled ? !action.isEnabled(ctx) : false}
    className={action.color ? `qa_${action.color}` : undefined}
  />
);

export default QuickActionMenu;
