import { useEffect, useRef } from "react";

import { useSettings } from "@/features/settings";

import ColumnPane from "./ColumnPane";
import type { ColumnBrowserProps } from "./types";

import "@/styles/components/ColumnBrowser.css";

// Finder-style column view: the current folder's ancestors side by side, the active column (the
// regular listing, passed as children) and, when one folder is selected, a trailing column with
// its contents. The strip scrolls horizontally; each column scrolls on its own.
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

  // The newest column is the one being worked in: keep the right end of the strip in view after
  // every step (deeper, back, or a new trailing column).
  useEffect(() => {
    const strip = stripRef.current;
    if (strip) strip.scrollLeft = strip.scrollWidth;
  }, [path, trailing?.dir, ancestors.length]);

  return (
    <div ref={stripRef} className="column_browser">
      {ancestors.map((column) => (
        <ColumnPane
          key={column.dir}
          column={column}
          colorfulFileTypes={settings.colorfulFileTypes}
          onPick={onPick}
          onOpenFile={onOpenFile}
        />
      ))}
      {activePlaceholder ? (
        <ColumnPane
          key={`active:${activePlaceholder.dir}`}
          column={activePlaceholder}
          colorfulFileTypes={settings.colorfulFileTypes}
          onPick={onPick}
          onOpenFile={onOpenFile}
        />
      ) : (
        <div
          className="column_pane column_pane_active"
          onScroll={onActiveScroll}
        >
          {children}
        </div>
      )}
      {trailing && (
        <ColumnPane
          key={trailing.dir}
          column={trailing}
          colorfulFileTypes={settings.colorfulFileTypes}
          onPick={onPick}
          onOpenFile={onOpenFile}
        />
      )}
    </div>
  );
};

export default ColumnBrowser;
