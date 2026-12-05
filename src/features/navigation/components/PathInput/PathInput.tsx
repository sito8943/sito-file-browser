import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { faClockRotateLeft, faFolder } from "@fortawesome/free-solid-svg-icons";

import Button from "@/shared/components/elements/Button";
import Icon from "@/shared/components/elements/Icon";
import TextInput from "@/shared/components/elements/TextInput";
import { KEY } from "@/shared/constants";
import { classNames } from "@/shared/utils";
import { t } from "@/lang";
import { USAGE_EVENT, useUsage } from "@/shared/usage";

import { useDropdownCoords } from "../../hooks/useDropdownCoords";
import { usePathSuggestions } from "../../hooks/usePathSuggestions";
import { useRecentPaths } from "../../hooks/useRecentPaths";
import {
  NO_ACTIVE_ITEM,
  PATH_DROPDOWN_GAP,
  PATH_FIELD_ARIA,
  PATH_ITEM_KIND,
} from "./constants";
import type { PathInputProps } from "./types";
import { withTrailingSlash } from "./utils";

// Shares the dropdown look (.path_recents*) with the search field's recent-searches menu.
import "@/styles/components/PathSearch.css";
import "@/styles/components/PathInput.css";

// Editable directory path. A local draft prevents navigating on every keystroke; the parent
// remounts it (via `key={path}`) to reset the draft after any navigation. Commits on Enter/blur,
// and (when used as the breadcrumbs' edit mode) leaves edit mode via onExit on Enter/blur/Escape.
// Untouched, it offers the session's recent folders; once edited, completions of the typed
// local path (↑/↓ to pick, Tab to complete, Enter to go).
const PathInput = ({ path, onCommit, autoFocus, onExit }: PathInputProps) => {
  const [draft, setDraft] = useState(path);
  const [highlighted, setHighlighted] = useState<number>(NO_ACTIVE_ITEM);
  const inputRef = useRef<HTMLInputElement>(null);
  const { track } = useUsage();

  const edited = draft !== path;
  const { recentPaths, clearRecentPaths } = useRecentPaths();
  const suggestions = usePathSuggestions(draft, edited);
  const kind = edited ? PATH_ITEM_KIND.SUGGESTION : PATH_ITEM_KIND.HISTORY;
  const items = edited
    ? suggestions
    : recentPaths.filter((recent) => recent !== path);
  const open = items.length > 0;
  const coords = useDropdownCoords(inputRef, open, PATH_DROPDOWN_GAP);

  // Suggestions arrive async and may shrink under a stale highlight: clamp it on read.
  const active = highlighted < items.length ? highlighted : NO_ACTIVE_ITEM;

  // Any edit produces a new list, so it also drops the highlighted row.
  const changeDraft = (next: string) => {
    setDraft(next);
    setHighlighted(NO_ACTIVE_ITEM);
  };

  // Focus + select on mount so the raw path is immediately ready to copy or overwrite.
  useEffect(() => {
    if (autoFocus) inputRef.current?.select();
  }, [autoFocus]);

  const commitDraft = () => {
    if (draft !== path) onCommit(draft);
  };

  const trackPick = () =>
    track(
      kind === PATH_ITEM_KIND.HISTORY
        ? USAGE_EVENT.NAV.PATH_HISTORY_PICK
        : USAGE_EVENT.NAV.PATH_SUGGESTION_PICK,
    );

  const goTo = (target: string) => {
    trackPick();
    if (target !== path) onCommit(target);
    onExit?.();
  };

  // Fill the field with a row (folders get a trailing "/" so their children list next).
  const complete = (target: string) => {
    trackPick();
    changeDraft(
      kind === PATH_ITEM_KIND.SUGGESTION ? withTrailingSlash(target) : target,
    );
  };

  const clearHistory = () => {
    track(USAGE_EVENT.NAV.PATH_HISTORY_CLEAR);
    clearRecentPaths();
    setHighlighted(NO_ACTIVE_ITEM);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === KEY.ARROW_DOWN || event.key === KEY.ARROW_UP) {
      if (!open) return;
      event.preventDefault();
      const step = event.key === KEY.ARROW_DOWN ? 1 : -1;
      const first = step > 0 ? 0 : items.length - 1;
      setHighlighted(
        active === NO_ACTIVE_ITEM
          ? first
          : (active + step + items.length) % items.length,
      );
    } else if (event.key === KEY.TAB) {
      if (!open) return; // Plain Tab still moves focus.
      event.preventDefault();
      complete(items[active === NO_ACTIVE_ITEM ? 0 : active]);
    } else if (event.key === KEY.ENTER) {
      if (active !== NO_ACTIVE_ITEM) return goTo(items[active]);
      commitDraft();
      onExit?.();
    } else if (event.key === KEY.ESCAPE) {
      onExit?.(); // cancel without committing
    }
  };

  return (
    <>
      <TextInput
        unstyled
        ref={inputRef}
        value={draft}
        onChange={(event) => changeDraft(event.target.value)}
        onKeyDown={handleKeyDown}
        onBlur={() => {
          commitDraft();
          onExit?.();
        }}
        placeholder={t.pathbar.pathPlaceholder}
        className="shadow"
        role={PATH_FIELD_ARIA.FIELD_ROLE}
        aria-expanded={open}
        aria-autocomplete={PATH_FIELD_ARIA.AUTOCOMPLETE}
      />

      {open &&
        coords &&
        createPortal(
          <div
            className="path_recents path_suggestions shadow"
            role={PATH_FIELD_ARIA.LIST_ROLE}
            style={{ top: coords.top, left: coords.left, width: coords.width }}
          >
            {kind === PATH_ITEM_KIND.HISTORY && (
              <div className="path_recents_header">
                <span>{t.pathbar.recentFolders}</span>
                {/* preventDefault on mousedown so clicking doesn't blur (commit + close) the field. */}
                <Button
                  unstyled
                  className="path_recents_clear"
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={clearHistory}
                >
                  {t.pathbar.clearRecents}
                </Button>
              </div>
            )}
            {items.map((item, index) => (
              <Button
                key={item}
                unstyled
                role={PATH_FIELD_ARIA.ITEM_ROLE}
                aria-selected={index === active}
                className={classNames(
                  "path_recents_item",
                  index === active && "active",
                )}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => goTo(item)}
              >
                <Icon
                  icon={
                    kind === PATH_ITEM_KIND.HISTORY
                      ? faClockRotateLeft
                      : faFolder
                  }
                />
                <span>{item}</span>
              </Button>
            ))}
          </div>,
          document.body,
        )}
    </>
  );
};

export default PathInput;
