import {
  faList,
  faTableCellsLarge,
  faTableColumns,
} from "@fortawesome/free-solid-svg-icons";

import { VIEW_MODE, type ViewMode } from "@/shared/constants";
import { USAGE_EVENT } from "@/shared/usage";
import { t } from "@/lang";

export const VIEW_OPTIONS = [
  { value: VIEW_MODE.LIST, icon: faList, label: () => t.pathbar.listView },
  {
    value: VIEW_MODE.GRID,
    icon: faTableCellsLarge,
    label: () => t.pathbar.gridView,
  },
  {
    value: VIEW_MODE.COLUMN,
    icon: faTableColumns,
    label: () => t.pathbar.columnView,
  },
] as const;

// Usage event counted when the user picks each view (buttons or the cycle hotkey).
export const VIEW_USAGE_EVENT: Record<ViewMode, string> = {
  [VIEW_MODE.GRID]: USAGE_EVENT.VIEW.GRID,
  [VIEW_MODE.LIST]: USAGE_EVENT.VIEW.LIST,
  [VIEW_MODE.COLUMN]: USAGE_EVENT.VIEW.COLUMN,
};

// Any `scheme://` path (sftp://, smb://, tags://, recents://). Remote ones are not autocompleted
// yet (one round trip per keystroke; see plans/PATH_AUTOCOMPLETE_REMOTE_PLAN.md) nor kept in the
// recent-folders history, and virtual ones have no folders to list.
export const SCHEME_PATH_RE = /^[a-z][a-z0-9+.-]*:\/\//i;
