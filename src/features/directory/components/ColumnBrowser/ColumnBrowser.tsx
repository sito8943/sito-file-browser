import { Fragment, useEffect, useRef } from "react";

import { useSettings } from "@/features/settings";
import { classNames } from "@/shared/utils";

import ColumnPane from "./ColumnPane";
import ColumnResizeHandle from "./ColumnResizeHandle";
import type { ColumnBrowserProps, ColumnData } from "./types";
import { useColumnPaneResize } from "./useColumnPaneResize";
import { columnWidthStyle } from "./utils";

import "@/styles/components/ColumnBrowser.css";

// Finder-style column view: the current folder's ancestors side by side, the active column (the
// regular listing, passed as children) and, when one folder is selected, a trailing column with
// its contents. The strip scrolls horizontally; each column scrolls on its own and can be resized
// by dragging its right edge.
const ColumnBrowser = ({
  path,
  ancestors,
  trailing,
  activePlaceholder,
  onPick,
  onOpenFile,
  onActiveScroll,
  children,
}: ColumnBrowserProps) => {
  const { settings } = useSettings();
  const stripRef = useRef<HTMLDivElement>(null);
  const { widthOf, bindResize, resetWidth, resizing } =
    useColumnPaneResize(stripRef);

  // The newest column is the one being worked in: keep the right end of the strip in view after
  // every step (deeper, back, or a new trailing column).
  useEffect(() => {
    const strip = stripRef.current;
    if (strip) strip.scrollLeft = strip.scrollWidth;
  }, [path, trailing?.dir, ancestors.length]);

  const handle = (dir: string) => (
    <ColumnResizeHandle dir={dir} bind={bindResize} onReset={resetWidth} />
  );

  const sidePane = (column: ColumnData, key: string) => (
    <Fragment key={key}>
      <ColumnPane
        column={column}
        width={widthOf(column.dir)}
        colorfulFileTypes={settings.colorfulFileTypes}
        onPick={onPick}
        onOpenFile={onOpenFile}
      />
      {handle(column.dir)}
    </Fragment>
  );

  return (
    <div
      ref={stripRef}
      className={classNames("column_browser", resizing && "resizing")}
    >
      {ancestors.map((column) => sidePane(column, column.dir))}
      {activePlaceholder ? (
        sidePane(activePlaceholder, `active:${activePlaceholder.dir}`)
      ) : (
        <>
          <div
            className="column_pane column_pane_active"
            style={columnWidthStyle(widthOf(path))}
            onScroll={onActiveScroll}
            data-column-dir={path}
          >
            {children}
          </div>
          {handle(path)}
        </>
      )}
      {trailing && sidePane(trailing, trailing.dir)}
    </div>
  );
};

export default ColumnBrowser;
