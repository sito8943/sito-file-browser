import type { FolderThumbnail } from "../DirEntry/types";

// Side columns draw plain glyphs: no thumbnails, no folder mosaics.
export const NO_FOLDER_THUMBNAILS: FolderThumbnail[] = [];
export const NO_IMAGE = null;
export const noop = () => {};

// Side columns (ancestors, trailing) only navigate: the directory's marquee, context menu and
// click-to-deselect handlers skip anything inside them.
export const COLUMN_SIDE_SELECTOR = ".column_pane_side";

// Column resize (drag the right edge of a column). Clamp range in px; the default width is the
// --size-column-pane-width token, used until the user resizes.
export const COLUMN_PANE_MIN_WIDTH = 140;
export const COLUMN_PANE_MAX_WIDTH = 720;
// localStorage key for the width an Option/Alt-drag applies to every column.
export const COLUMN_PANE_WIDTH_STORAGE_KEY = "columnPaneWidth";
// Marks each column so a drag can measure the one it resizes (set as `data-column-dir` in JSX).
export const COLUMN_DIR_ATTRIBUTE = "data-column-dir";
