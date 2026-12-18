import { t } from "@/lang";

import type { ColumnResizeHandleProps } from "./types";

// The draggable right edge of a column (see useColumnPaneResize). It sits between two columns in
// the strip, so presses never reach the listing's marquee or click-to-deselect.
const ColumnResizeHandle = ({
  dir,
  bind,
  onReset,
}: ColumnResizeHandleProps) => (
  <div
    {...bind(dir)}
    className="column_resize_handle"
    role="separator"
    aria-orientation="vertical"
    aria-label={t.directory.resizeColumn}
    onMouseDown={(event) => event.stopPropagation()}
    onClick={(event) => event.stopPropagation()}
    onDoubleClick={(event) => {
      event.stopPropagation();
      onReset(dir, event.altKey);
    }}
  />
);

export default ColumnResizeHandle;
