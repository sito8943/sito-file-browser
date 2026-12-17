import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  faMagnifyingGlass,
  faClockRotateLeft,
} from "@fortawesome/free-solid-svg-icons";

import Button from "@/shared/components/elements/Button";
import Icon from "@/shared/components/elements/Icon";
import TextInput from "@/shared/components/elements/TextInput";
import { useRecentSearches } from "@/shared/search/recentSearches";
import { t } from "@/lang";
import { USAGE_EVENT, useUsage } from "@/shared/usage";

import "@/styles/components/PathSearch.css";

import { useDropdownCoords } from "../../hooks/useDropdownCoords";
import { RECENTS_GAP } from "./constants";
import type { PathSearchProps } from "./types";

// Persistent per-tab folder filter. The portaled recent-search menu stays outside the shell's
// overflow clipping; focus remains controlled by the existing search shortcut.
const PathSearch = ({
  value,
  onChange,
  inputRef,
  onFocusChange,
  placeholder = t.pathbar.searchPlaceholder,
}: PathSearchProps) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [focused, setFocused] = useState(false);

  const { recents, clearRecents } = useRecentSearches();
  const { track } = useUsage();
  const clearRecentSearches = () => {
    track(USAGE_EVENT.SEARCH.RECENT_CLEAR);
    clearRecents();
  };
  const showRecents = focused && !value && recents.length > 0;

  // Position the portaled dropdown under the box while it is open.
  const coords = useDropdownCoords(containerRef, showRecents, RECENTS_GAP);

  // Fill the field from a recent search; keep focus so the search runs immediately.
  const selectRecent = (query: string) => {
    track(USAGE_EVENT.SEARCH.RECENT_PICK);
    onChange(query);
    inputRef.current?.focus();
  };

  return (
    <div ref={containerRef} className="PathSearch shadow">
      <Icon className="path_search_icon" icon={faMagnifyingGlass} />
      <TextInput
        unstyled
        ref={inputRef}
        className="path_search_input"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onFocus={() => {
          setFocused(true);
          onFocusChange(true);
        }}
        onBlur={() => {
          setFocused(false);
          onFocusChange(false);
        }}
        placeholder={placeholder}
        aria-label={t.pathbar.search}
      />

      {showRecents &&
        coords &&
        createPortal(
          <div
            className="path_recents shadow"
            style={{ top: coords.top, left: coords.left, width: coords.width }}
          >
            <div className="path_recents_header">
              <span>{t.pathbar.recentSearches}</span>
              {/* preventDefault on mousedown so clicking doesn't blur (and close) the field. */}
              <Button
                unstyled
                className="path_recents_clear"
                onMouseDown={(event) => event.preventDefault()}
                onClick={clearRecentSearches}
              >
                {t.pathbar.clearRecents}
              </Button>
            </div>
            {recents.map((query) => (
              <Button
                key={query}
                unstyled
                className="path_recents_item"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => selectRecent(query)}
              >
                <Icon icon={faClockRotateLeft} />
                <span>{query}</span>
              </Button>
            ))}
          </div>,
          document.body,
        )}
    </div>
  );
};

export default PathSearch;
