import { faList, faTableCellsLarge } from "@fortawesome/free-solid-svg-icons";

import { VIEW_MODE } from "@/shared/constants";
import { t } from "@/lang";

export const VIEW_OPTIONS = [
  { value: VIEW_MODE.LIST, icon: faList, label: () => t.pathbar.listView },
  {
    value: VIEW_MODE.GRID,
    icon: faTableCellsLarge,
    label: () => t.pathbar.gridView,
  },
] as const;

// Any `scheme://` path (sftp://, smb://, tags://, recents://). Remote ones are not autocompleted
// yet (one round trip per keystroke; see plans/PATH_AUTOCOMPLETE_REMOTE_PLAN.md) nor kept in the
// recent-folders history, and virtual ones have no folders to list.
export const SCHEME_PATH_RE = /^[a-z][a-z0-9+.-]*:\/\//i;
