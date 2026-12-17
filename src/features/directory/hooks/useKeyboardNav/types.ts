import type { Dispatch, SetStateAction } from "react";

import { DirEntry } from "@/shared/models";
import { type ViewMode } from "@/shared/constants";

export type UseKeyboardNavArgs = {
  items: DirEntry[];
  view: ViewMode;
  enabled: boolean;
  // Current selection, so Escape only consumes the event (and deselects) when there's something
  // to clear — otherwise it falls through (e.g. to exit fullscreen).
  selectedIDs: string[];
  setSelectedIDs: Dispatch<SetStateAction<string[]>>;
  onOpen: (entry: DirEntry) => void;
  onTypeaheadChange: (query: string) => void;
  // Column view only: Right enters the selected folder's column, Left steps back to the parent
  // column. Elsewhere Left/Right move the cursor.
  onColumnForward?: () => void;
  onColumnBack?: () => void;
  // Column view, after a folder was clicked: a new type-to-find query searches the column that
  // folder opened instead of the active one, and every match is handed to `onMatch` (which steps
  // into that column). The whole query keeps that scope, even once the column became the active one.
  typeaheadScope?: TypeaheadScope | null;
};

export type TypeaheadScope = {
  items: DirEntry[];
  onMatch: (entry: DirEntry) => void;
};
