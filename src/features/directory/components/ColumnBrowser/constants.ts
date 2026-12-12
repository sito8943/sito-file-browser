import type { FolderThumbnail } from "../DirEntry/types";

// Side columns draw plain glyphs: no thumbnails, no folder mosaics.
export const NO_FOLDER_THUMBNAILS: FolderThumbnail[] = [];
export const NO_IMAGE = null;
export const noop = () => {};

// Side columns (ancestors, trailing) only navigate: the directory's marquee, context menu and
// click-to-deselect handlers skip anything inside them.
export const COLUMN_SIDE_SELECTOR = ".column_pane_side";
