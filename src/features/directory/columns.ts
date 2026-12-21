import { SORT_KEY, type SortKey } from "@/features/directory/constants";

export type ColumnWidths = Partial<Record<SortKey, number>>;

// List columns in display order. Header buttons and row cells follow this order, so the
// dynamic grid track list (built from the visible subset) stays aligned with both.
export const COLUMN_KEYS: SortKey[] = [
  SORT_KEY.NAME,
  SORT_KEY.MODIFIED,
  SORT_KEY.CREATED,
  SORT_KEY.ADDED,
  SORT_KEY.SIZE,
  SORT_KEY.KIND,
];

// Grid track for each column, matching the original fixed --list-grid template.
export const COLUMN_TRACK: Record<SortKey, string> = {
  [SORT_KEY.NAME]: "minmax(var(--list-col-name-min), 2.2fr)",
  [SORT_KEY.MODIFIED]: "minmax(var(--size-list-col-date), 1.4fr)",
  [SORT_KEY.CREATED]: "minmax(var(--size-list-col-date), 1.4fr)",
  [SORT_KEY.ADDED]: "minmax(var(--size-list-col-date), 1.4fr)",
  [SORT_KEY.SIZE]: "var(--size-list-col-size)",
  [SORT_KEY.KIND]: "var(--size-list-col-kind)",
};

// Canonicalise a column list: drop unknowns, force Name to always be present, and keep the
// fixed display order so it lines up with the rendered cells.
export const normalizeColumns = (cols: string[]): SortKey[] => {
  const wanted = new Set<string>(cols);
  wanted.add(SORT_KEY.NAME);
  return COLUMN_KEYS.filter((key) => wanted.has(key));
};

// Resized-column floor. Name never goes below its icon width (--list-col-name-min, see
// Directory.css), or the fixed-size icon would overflow into the next column.
const RESIZED_MIN: Partial<Record<SortKey, string>> = {
  [SORT_KEY.NAME]: "max(var(--size-list-col-min), var(--list-col-name-min))",
};
const DEFAULT_RESIZED_MIN = "var(--size-list-col-min)";

// Build the shared grid-template-columns value for the header and rows. Resized widths are stored
// as relative weights (captured from pixel geometry), so the proportions survive window resizing.
export const buildListGrid = (
  visible: SortKey[],
  widths: ColumnWidths = {},
): string =>
  visible
    .map((key) =>
      widths[key] === undefined
        ? COLUMN_TRACK[key]
        : `minmax(${RESIZED_MIN[key] ?? DEFAULT_RESIZED_MIN}, ${widths[key]}fr)`,
    )
    .join(" ");
