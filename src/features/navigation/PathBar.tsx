import { useCallback, useEffect, useRef, useState } from "react";

import { useStateContext } from "@/shared/providers/StateProvider";
import IconButton, {
  ICON_BUTTON_SIZE,
  ICON_BUTTON_VARIANT,
} from "@/shared/components/elements/IconButton";
import { RECENTS, UI_STYLE_ATTRIBUTE } from "@/shared/constants";
import { useKeymap, formatBinding, KEYMAP_ACTION } from "@/shared/keymap";
import { basename, isTagsPath, tagFromPath, dirname } from "@/shared/utils";
import { useDirectory } from "@/features/directory";
import { useResolvedUiStyle, useSettings } from "@/features/settings";
import { t } from "@/lang";
import { USAGE_EVENT, useUsage } from "@/shared/usage";
import { pathBarLeadingSlot } from "@/shared/slots";

import { usePathBarShortcuts } from "./hooks/usePathBarShortcuts";
import { recentPathsStore } from "./hooks/useRecentPaths";
import PathField from "./components/PathField";
import { CrumbHistory, CrumbHome } from "./components/PathCrumbs";
import PathSearch from "./components/PathSearch";
import SearchFilters from "./components/SearchFilters";
import ViewToggles from "./components/ViewToggles";
import InfoToggle from "./components/InfoToggle";
import { useViewChoice } from "./hooks/useViewChoice";
import { SCHEME_PATH_RE } from "./constants";
import { expandHome } from "./utils";

import {
  faArrowLeft,
  faArrowRight,
  faArrowUp,
  faHouse,
} from "@fortawesome/free-solid-svg-icons";

import "@/styles/components/PathBar.css";

// A plain callback ref (the slot's own function), read once outside render.
const attachLeadingSlot = pathBarLeadingSlot.attach;

const PathBar = () => {
  const {
    fs,
    path,
    setPath,
    canGoBack,
    canGoForward,
    goBack,
    goForward,
    toggleShowHidden,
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
        if (entry.metadata.isFile || entry.metadata.isBrokenLink) {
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

  const { switchView } = useViewChoice();
  // The Windows style moves the view and info toggles to the command bar (QuickBar), as Explorer
  // does, and names the folder in the search placeholder ("Search Documents").
  const windowsStyle = useResolvedUiStyle() === UI_STYLE_ATTRIBUTE.WINDOWS;
  // Real folders show breadcrumbs; Recents and tag views show a plain label instead.
  const showsCrumbs = path !== RECENTS && !isTagsPath(path);
  // Windows style: like File Explorer's address box, the breadcrumbs start with the house (Home
  // moves inside the box) and end with the recent-folders chevron.
  const homeInBox = windowsStyle && showsCrumbs;
  const searchPlaceholder =
    windowsStyle && path && showsCrumbs
      ? t.pathbar.searchIn(basename(path))
      : undefined;

  // The focus-path shortcut opens the path field's input. Keyed by path so any navigation
  // (including committing from the input) drops back to breadcrumbs, like the field's remount.
  const [editingPath, setEditingPath] = useState<string | null>(null);
  const pathEditing = editingPath === path;
  const setPathEditing = useCallback(
    (editing: boolean) => setEditingPath(editing ? path : null),
    [path],
  );
  const focusPath = useCallback(() => setPathEditing(true), [setPathEditing]);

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
    focusPath: showsCrumbs ? focusPath : null,
    closeSearch,
    searchActive: searchFocused || search.length > 0,
  });

  return (
    <div className="PathBar">
      {/* Windows style: the sidebar's header buttons are drawn here, left of Back. */}
      {windowsStyle && (
        <div className="path_bar_leading" ref={attachLeadingSlot} />
      )}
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

      {settings.showToolbarHome && !homeInBox && (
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
        <PathField
          key={path}
          path={path}
          onCommit={commitPath}
          editing={pathEditing}
          onEditingChange={setPathEditing}
          leading={
            homeInBox && settings.showToolbarHome ? (
              <CrumbHome onHome={goHome} />
            ) : undefined
          }
          trailing={homeInBox ? <CrumbHistory /> : undefined}
        />
      )}

      <PathSearch
        value={search}
        onChange={setSearch}
        inputRef={searchInputRef}
        onFocusChange={setSearchFocused}
        placeholder={searchPlaceholder}
      />

      {/* Search-result filters live just left of the view toggle, only while a search is active. */}
      {search.trim().length > 0 && <SearchFilters />}

      {settings.showToolbarViews && !windowsStyle && <ViewToggles />}

      {settings.showToolbarInfo && !windowsStyle && <InfoToggle />}
    </div>
  );
};

export default PathBar;
