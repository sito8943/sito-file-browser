import { useCallback, useEffect, useRef, useState } from "react";

import { useStateContext } from "@/shared/providers/StateProvider";
import IconButton, {
  ICON_BUTTON_SIZE,
  ICON_BUTTON_VARIANT,
} from "@/shared/components/elements/IconButton";
import { RECENTS, type ViewMode } from "@/shared/constants";
import { useKeymap, formatBinding, KEYMAP_ACTION } from "@/shared/keymap";
import { classNames, isTagsPath, tagFromPath, dirname } from "@/shared/utils";
import { useDirectory } from "@/features/directory";
import { useSettings } from "@/features/settings";
import { t } from "@/lang";
import { USAGE_EVENT, useUsage } from "@/shared/usage";

import { usePathBarShortcuts } from "./hooks/usePathBarShortcuts";
import { recentPathsStore } from "./hooks/useRecentPaths";
import PathField from "./components/PathField";
import PathSearch from "./components/PathSearch";
import SearchFilters from "./components/SearchFilters";
import { SCHEME_PATH_RE, VIEW_OPTIONS, VIEW_USAGE_EVENT } from "./constants";
import { expandHome } from "./utils";

import {
  faArrowLeft,
  faArrowRight,
  faArrowUp,
  faHouse,
  faCircleInfo,
} from "@fortawesome/free-solid-svg-icons";

import "@/styles/components/PathBar.css";

const PathBar = () => {
  const {
    fs,
    path,
    setPath,
    canGoBack,
    canGoForward,
    goBack,
    goForward,
    view,
    setView,
    toggleShowHidden,
    infoPanelOpen,
    toggleInfoPanel,
    search,
    setSearch,
  } = useStateContext();

  const { track } = useUsage();
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [searchFocused, setSearchFocused] = useState(false);

  // The search shortcut focuses the persistent field without stealing focus on navigation.
  const focusSearch = useCallback(() => {
    searchInputRef.current?.focus();
    searchInputRef.current?.select();
  }, []);
  const closeSearch = useCallback(() => {
    setSearch("");
    searchInputRef.current?.blur();
  }, [setSearch]);

  const { revealEntries } = useDirectory();

  // Record every visited local folder (any tab, any way of getting there) in the session history
  // the path field offers. Remote and virtual (`scheme://`) paths and the Volumes root are skipped.
  useEffect(() => {
    if (path && !SCHEME_PATH_RE.test(path)) recentPathsStore.add(path);
  }, [path]);

  // Committing a FILE path in the path field navigates to its folder, then reveals the file once
  // that directory's listing has loaded. Anything else — a folder, or a path that can't be
  // stat'ed — navigates as before (a bad path surfaces through the normal load-error handling).
  const commitPath = useCallback(
    async (typed: string) => {
      const next = await expandHome(typed);
      try {
        const entry = await fs.getEntry(next);
        if (entry.metadata.isFile) {
          revealEntries(dirname(entry.path), [entry.path]);
          return;
        }
      } catch {
        // Not stat-able (missing, remote error, virtual path) → plain navigation below.
      }
      setPath(next);
    },
    [fs, setPath, revealEntries],
  );

  const goHome = () => {
    track(USAGE_EVENT.NAV.HOME);
    setPath("");
  };

  // Go up one level to the parent directory. Uses the POSIX separator since paths come from the backend as '/'.
  const goUp = () => {
    if (path === RECENTS || isTagsPath(path)) return; // Virtual views have no parent.
    // The hotkey fires at the Volumes root too, where there is nothing above to go to.
    if (path !== "") track(USAGE_EVENT.NAV.UP);
    if (path === "" || path === "/") return setPath("");
    const trimmed = path.replace(/\/+$/, "");
    const idx = trimmed.lastIndexOf("/");
    setPath(idx <= 0 ? "/" : trimmed.slice(0, idx));
  };

  // User-initiated view changes only (buttons, hotkey); the per-folder view restored on load
  // calls setView directly and is not a use of the feature. Re-pressing the active one is no change.
  const chooseView = (next: ViewMode) => {
    if (next === view) return;
    track(VIEW_USAGE_EVENT[next]);
    setView(next);
  };
  // The hotkey cycles through the views in toolbar order.
  const switchView = () => {
    const index = VIEW_OPTIONS.findIndex((option) => option.value === view);
    chooseView(VIEW_OPTIONS[(index + 1) % VIEW_OPTIONS.length].value);
  };

  const { keymap } = useKeymap();
  // Customizable toolbar (Settings › Appearance › Toolbar): hidden groups keep their shortcuts.
  const { settings } = useSettings();
  usePathBarShortcuts({
    goBack,
    goForward,
    goUp,
    goHome,
    toggleView: switchView,
    toggleHidden: toggleShowHidden,
    toggleInfo: toggleInfoPanel,
    toggleSearch: focusSearch,
    closeSearch,
    searchActive: searchFocused || search.length > 0,
  });

  return (
    <div className="PathBar">
      {settings.showToolbarNavigation && (
        <div className="controls shadow">
          <IconButton
            icon={faArrowLeft}
            onClick={goBack}
            disabled={!canGoBack}
            variant={ICON_BUTTON_VARIANT.BOXED}
            size={ICON_BUTTON_SIZE.LG}
            tooltip={t.pathbar.back}
            hotkey={formatBinding(keymap[KEYMAP_ACTION.NAV_BACK])}
            aria-label={t.pathbar.back}
          />
          <IconButton
            icon={faArrowRight}
            onClick={goForward}
            disabled={!canGoForward}
            variant={ICON_BUTTON_VARIANT.BOXED}
            size={ICON_BUTTON_SIZE.LG}
            tooltip={t.pathbar.forward}
            hotkey={formatBinding(keymap[KEYMAP_ACTION.NAV_FORWARD])}
            aria-label={t.pathbar.forward}
          />
          <IconButton
            icon={faArrowUp}
            onClick={goUp}
            disabled={path === "" || path === RECENTS || isTagsPath(path)}
            variant={ICON_BUTTON_VARIANT.BOXED}
            size={ICON_BUTTON_SIZE.LG}
            tooltip={t.pathbar.up}
            hotkey={formatBinding(keymap[KEYMAP_ACTION.NAV_UP])}
            aria-label={t.pathbar.up}
          />
        </div>
      )}

      {settings.showToolbarHome && (
        <IconButton
          icon={faHouse}
          onClick={goHome}
          variant={ICON_BUTTON_VARIANT.BOXED}
          size={ICON_BUTTON_SIZE.LG}
          tooltip={t.pathbar.home}
          hotkey={formatBinding(keymap[KEYMAP_ACTION.GO_HOME])}
          aria-label={t.pathbar.home}
          className="shadow"
        />
      )}

      {path === RECENTS ? (
        <div className="path_label shadow">{t.pathbar.recents}</div>
      ) : isTagsPath(path) ? (
        <div className="path_label shadow">{tagFromPath(path)}</div>
      ) : (
        <PathField key={path} path={path} onCommit={commitPath} />
      )}

      <PathSearch
        value={search}
        onChange={setSearch}
        inputRef={searchInputRef}
        onFocusChange={setSearchFocused}
      />

      {/* Search-result filters live just left of the view toggle, only while a search is active. */}
      {search.trim().length > 0 && <SearchFilters />}

      {/* One group: the mac style draws it as a single segmented pill (PathBar.css). */}
      {settings.showToolbarViews && (
        <div className="view_toggles">
          {VIEW_OPTIONS.map(({ value, icon, label }) => (
            <IconButton
              key={value}
              icon={icon}
              onClick={() => chooseView(value)}
              variant={ICON_BUTTON_VARIANT.BOXED}
              size={ICON_BUTTON_SIZE.LG}
              tooltip={label()}
              hotkey={formatBinding(keymap[KEYMAP_ACTION.TOGGLE_VIEW])}
              aria-label={label()}
              aria-pressed={view === value}
              className={classNames(
                "shadow",
                "view_toggle",
                view === value && "active",
              )}
            />
          ))}
        </div>
      )}

      {settings.showToolbarInfo && (
        <IconButton
          icon={faCircleInfo}
          onClick={toggleInfoPanel}
          variant={ICON_BUTTON_VARIANT.BOXED}
          size={ICON_BUTTON_SIZE.LG}
          tooltip={t.pathbar.toggleInfo}
          hotkey={formatBinding(keymap[KEYMAP_ACTION.TOGGLE_INFO])}
          aria-label={t.pathbar.toggleInfo}
          className={classNames(
            "shadow",
            "info_toggle",
            infoPanelOpen && "active",
          )}
        />
      )}
    </div>
  );
};

export default PathBar;
