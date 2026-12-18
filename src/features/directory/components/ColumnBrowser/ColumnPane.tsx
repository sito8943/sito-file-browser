import { useEffect, useRef } from "react";

import Button from "@/shared/components/elements/Button";
import Spinner from "@/shared/components/elements/Spinner";
import { basename, classNames, extension } from "@/shared/utils";
import { USAGE_EVENT, useUsage } from "@/shared/usage";
import { DirEntry } from "@/shared/models";
import { useTags } from "@/shared/providers/TagsProvider";

import { COLUMN_LOADER_DELAY_MS } from "../../constants";
import { useDelayedFlag } from "../../hooks/useDelayedFlag";
import { EntryIcon } from "../DirEntry/EntryIcon";
import { NO_TAGS } from "../EntriesView/constants";

import { NO_FOLDER_THUMBNAILS, NO_IMAGE, noop } from "./constants";
import { columnWidthStyle, sameDir } from "./utils";
import type { ColumnPaneProps } from "./types";

// A read-only side column of the column view (an ancestor or the trailing column). It only
// navigates: a click makes its folder the active column with that entry selected. Selection,
// rename, drag and context menus stay in the active column, which is the regular listing.
const ColumnPane = ({
  column,
  width,
  colorfulFileTypes,
  onPick,
  onOpenFile,
}: ColumnPaneProps) => {
  const { dir, entries, highlight } = column;
  const { track } = useUsage();
  const paneRef = useRef<HTMLDivElement>(null);
  const highlightRef = useRef<HTMLButtonElement>(null);
  // Placeholder ref for EntryIcon: side columns never render a thumbnail <img>.
  const imgRef = useRef<HTMLImageElement>(null);
  // A quick read leaves the column blank for a moment instead of flashing a spinner.
  const slowLoad = useDelayedFlag(entries === null, COLUMN_LOADER_DELAY_MS);

  // Finder tags colour the icons as in the active column. Read once per column from the shared
  // store, which keeps them by path (folders already seen cost nothing) and never reads twice.
  const { tags: tagsByPath, loadTags } = useTags();
  useEffect(() => {
    if (entries) void loadTags(entries.map((entry) => entry.path));
  }, [entries, loadTags]);

  // Keep the open step of the path in view once the listing arrives. scrollTop (not
  // scrollIntoView) so the row never drags the horizontal column strip along with it.
  useEffect(() => {
    const pane = paneRef.current;
    const row = highlightRef.current;
    if (!pane || !row) return;
    pane.scrollTop = row.offsetTop - (pane.clientHeight - row.offsetHeight) / 2;
  }, [entries, highlight]);

  const pick = (entry: DirEntry | null) => {
    track(USAGE_EVENT.VIEW.COLUMN_NAVIGATE);
    onPick(
      dir,
      entry ? { path: entry.path, isDir: entry.metadata.isDir } : null,
    );
  };

  return (
    <div
      ref={paneRef}
      className="column_pane column_pane_side"
      style={columnWidthStyle(width)}
      data-column-dir={dir}
      role="listbox"
      aria-label={basename(dir)}
      // A press here must not start the directory's rubber-band selection: side entries aren't
      // part of the active listing it selects from.
      onMouseDown={(event) => event.stopPropagation()}
      onClick={(event) => {
        // Rows stop here; a click on the empty floor opens the column itself.
        event.stopPropagation();
        pick(null);
      }}
    >
      {entries === null
        ? slowLoad && (
            <div className="column_pane_loading">
              <Spinner />
            </div>
          )
        : entries.map((entry) => {
            const open = !!highlight && sameDir(entry.path, highlight);
            return (
              <Button
                unstyled
                key={entry.path}
                ref={open ? highlightRef : undefined}
                // eslint-disable-next-line i18next/no-literal-string -- ARIA role, not copy
                role="option"
                aria-selected={open}
                className={classNames(
                  "column_row",
                  open && "open",
                  entry.name.startsWith(".") && "hidden",
                )}
                onClick={(event) => {
                  event.stopPropagation();
                  pick(entry);
                }}
                onDoubleClick={() => {
                  if (!entry.metadata.isDir) onOpenFile(entry);
                }}
              >
                <EntryIcon
                  path={entry.path}
                  colorfulFileTypes={colorfulFileTypes}
                  isDir={entry.metadata.isDir}
                  tags={tagsByPath[entry.path] ?? NO_TAGS}
                  extension={entry.metadata.isDir ? "" : extension(entry.name)}
                  imgSrc={NO_IMAGE}
                  imgRef={imgRef}
                  finishLoad={noop}
                  folderThumbnails={NO_FOLDER_THUMBNAILS}
                />
                <span className="column_row_name">{entry.name}</span>
                {entry.metadata.isDir && (
                  <span className="column_row_chevron" aria-hidden="true" />
                )}
              </Button>
            );
          })}
    </div>
  );
};

export default ColumnPane;
