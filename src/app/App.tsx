import {
  useState,
  useEffect,
  useMemo,
  useCallback,
  useRef,
  type CSSProperties,
} from "react";
import { useNavigate, useLocation } from "react-router";
import { getCurrentWindow } from "@tauri-apps/api/window";

import { StateProvider } from "@/shared/providers/StateProvider";
import { ModalProvider } from "@/shared/providers/ModalProvider";
import { ConfirmProvider } from "@/shared/providers/ConfirmProvider";
import { CompressProvider } from "@/shared/providers/CompressProvider";
import { FolderPickerProvider } from "@/shared/providers/FolderPickerProvider";
import { FilePickerProvider } from "@/shared/providers/FilePickerProvider";
import { TagsProvider } from "@/shared/providers/TagsProvider";
import { SystemIconsProvider } from "@/shared/providers/SystemIconsProvider";
import {
  KeymapProvider,
  HotkeyProvider,
  ShortcutHelpProvider,
} from "@/shared/keymap";

import SideBar, { SidebarResizeHandle } from "@/features/sidebar";
import { OnboardingProvider, OnboardingDialog } from "@/features/onboarding";
import { ChangelogProvider, ChangelogDialog } from "@/features/changelog";
import ShortcutsDialog from "@/features/shortcuts";
import MenuBar from "@/features/menuBar";
import { SettingsProvider } from "@/features/settings";
import {
  RemoteProvider,
  PairDeviceDialog,
  RemoteIndicator,
} from "@/features/remote";
import { useTabs, saveStartupConfig } from "@/features/tabs";
import ToastStack from "@/shared/components/patterns/ToastStack";
import { DataChoices, USAGE_EVENT, useUsage } from "@/shared/usage";

import AppContent from "./AppContent";
import { useToasts } from "./hooks/useToasts";
import { useZoom } from "./hooks/useZoom";
import { useDirectoryContents } from "./hooks/useDirectoryContents";
import { useStaleMountRedirect } from "./hooks/useStaleMountRedirect";
import { useSidebarCollapsed } from "./hooks/useSidebarCollapsed";
import { useUpdateCheck } from "./hooks/useUpdateCheck";
import { useAppSettings } from "./hooks/useAppSettings";
import { useDockMenu } from "./hooks/useDockMenu";
import { useTheme } from "./hooks/useTheme";
import { useFileTypes } from "./hooks/useFileTypes";
import { useAccent } from "./hooks/useAccent";
import { useUiStyle } from "./hooks/useUiStyle";
import { useNativeChrome } from "./hooks/useNativeChrome";
import { useWindowActive } from "./hooks/useWindowActive";
import { useSidebarSize } from "./hooks/useSidebarSize";
import { useReduceTransparency } from "./hooks/useReduceTransparency";
import { useControlBridge } from "./hooks/useControlBridge";
import { useControlProbe } from "./hooks/useControlProbe";
import { usePageUsage } from "./hooks/usePageUsage";
import { useWindowOriginUsage } from "./hooks/useWindowOriginUsage";

import { notify, setToastsEnabled, TOAST_TYPE } from "@/shared/toast";
import { prewarmDragIcon } from "@/shared/services/api";
import { prewarmDragGlyphs } from "@/features/directory/dragPreview";
import { FileSystemManager } from "@/shared/managers/FileSystemManager";
import { classNames, hasNativeChrome, resolveUiStyle } from "@/shared/utils";
import { t } from "@/lang";
import {
  VIEW_MODE,
  GLYPH_SET,
  UI_STYLE_ATTRIBUTE,
  type ViewMode,
  type StartupMode,
  type DragDropAction,
  type Theme,
  type Accent,
  type UiStyle,
} from "@/shared/constants";

const App = () => {
  const navigate = useNavigate();
  const location = useLocation();
  usePageUsage(location.pathname);
  useWindowOriginUsage();
  const { track } = useUsage();

  // Single domain manager instance for the whole app, provided through context.
  const fs = useMemo(() => new FileSystemManager(), []);

  // App-wide settings persisted in settings.toml; hydrated on launch.
  const {
    settings,
    update,
    saving: savingSettings,
    ready: settingsReady,
  } = useAppSettings();
  // Each concern owns its own state and side effects; the composition root just wires them
  // together into the shared context (see ARCHITECTURE_RULES §6, §4).
  const tabs = useTabs(settings.activateNewTabs, settings.rememberScrollOnUp);
  // A denied system folder must never strand the active tab. Prefer the real history transition
  // so Back/Forward semantics stay intact; a restored/direct path has no previous entry, so the
  // Volumes view is its safe fallback. The bounce must never be silent — the toast says why and
  // clicking it opens the Full Disk Access pane (always clickable: it's the fix, not a nicety).
  // stepBack, not goBack: this bounce is automatic and must not count as the user's Back.
  const { canGoBack, stepBack, setPath } = tabs;
  const leaveAccessDeniedPath = useCallback(() => {
    if (canGoBack) stepBack();
    else setPath("");
    notify(t.directory.accessDenied.bounced, TOAST_TYPE.ERROR, () => {
      track(USAGE_EVENT.APP.NOTICE_FULL_DISK_ACCESS);
      fs.openFullDiskAccessSettings();
    });
  }, [canGoBack, stepBack, setPath, fs, track]);
  const directory = useDirectoryContents({
    fs,
    path: tabs.path,
    navigate,
    locationPathname: location.pathname,
    hideSystemRecents: settings.hideSystemRecents,
    onAccessDenied: leaveAccessDeniedPath,
  });
  // Bounce out of a folder whose mount vanished (SMB server shut down, disk ejected) instead of
  // stranding the user in a dead, empty directory.
  useStaleMountRedirect(tabs.path, directory.volumes, tabs.setPath);
  useTheme(settings.theme as Theme);
  useFileTypes(settings.fileTypeExtensions);
  useAccent(settings.accentColor as Accent);
  useUiStyle(settings.uiStyle as UiStyle);
  // Platform look on its own OS: system icons for entries (Finder / Windows shell) and the platform's
  // interface glyphs — SF Symbols on macOS, Segoe Fluent Icons on Windows (SystemIconsProvider
  // below). The Windows look on macOS keeps Font Awesome: the Fluent font isn't there.
  const uiStyle = settings.uiStyle as UiStyle;
  const nativeStyle = hasNativeChrome(uiStyle);
  const glyphSet =
    resolveUiStyle(uiStyle) === UI_STYLE_ATTRIBUTE.MAC
      ? GLYPH_SET.SF_SYMBOLS
      : GLYPH_SET.FLUENT;
  useNativeChrome(uiStyle, settings.theme as Theme);
  useSidebarSize(settings.uiStyle as UiStyle);
  useReduceTransparency();
  useWindowActive();
  const [view, setView] = useState<ViewMode>(VIEW_MODE.GRID);
  const zoom = useZoom(fs, tabs.path, view, settings.defaultZoom);
  const { toasts, dismissToast } = useToasts();
  const sidebar = useSidebarCollapsed();
  // Launch-time check for a newer GitHub release (toast on hit); off via Settings › Updates.
  useUpdateCheck(settings.checkForUpdates, settingsReady);

  // Feed the macOS Dock right-click menu (recent folders + quick actions) and handle its clicks.
  useDockMenu({
    path: tabs.path,
    newTab: tabs.newTab,
    homePath: settings.homePath,
  });

  // Bridge this window to the headless control channel (`sfb ui …` / MCP): mirror UI state to Rust
  // and apply inbound navigate requests.
  useControlBridge({
    tabs: tabs.tabs,
    activeTabId: tabs.activeTabId,
    path: tabs.path,
    view,
    setPath: tabs.setPath,
    newTab: tabs.newTab,
    closeTab: tabs.closeTab,
    reorderTab: tabs.reorderTab,
  });

  // Headless drag-drop diagnostics for `sfb ui-probe` (lets the AI inspect the drop hit-test).
  useControlProbe();

  const toggleShowHidden = useCallback(() => {
    const next = !settings.showHidden;
    update({ showHidden: next });
    notify(
      next ? t.directory.showingHidden : t.directory.hidingHidden,
      TOAST_TYPE.INFO,
    );
  }, [settings.showHidden, update]);

  const toggleHideSystemRecents = useCallback(
    () => update({ hideSystemRecents: !settings.hideSystemRecents }),
    [settings.hideSystemRecents, update],
  );

  const toggleShowToasts = useCallback(
    () => update({ showToasts: !settings.showToasts }),
    [settings.showToasts, update],
  );

  const toggleConfirmDragDrop = useCallback(
    () => update({ confirmDragDrop: !settings.confirmDragDrop }),
    [settings.confirmDragDrop, update],
  );

  const toggleClickableToasts = useCallback(
    () => update({ clickableToasts: !settings.clickableToasts }),
    [settings.clickableToasts, update],
  );

  const toggleDragToExternalApps = useCallback(
    () => update({ dragToExternalApps: !settings.dragToExternalApps }),
    [settings.dragToExternalApps, update],
  );

  // Keep the toast bridge's enabled flag in sync so notify() (callable from non-React code)
  // honors the setting.
  useEffect(() => {
    setToastsEnabled(settings.showToasts);
  }, [settings.showToasts]);

  // Dialogs render outside the .App subtree (their providers wrap it), so the modal-surface opacity
  // is set on the document root where they can inherit it (see Dialog.css).
  useEffect(() => {
    document.documentElement.style.setProperty(
      "--dialog-opacity",
      String(settings.dialogOpacity),
    );
  }, [settings.dialogOpacity]);

  // Context-menu submenu flyouts are portaled to <body>, outside .App, so they don't inherit the
  // inline --context-menu-opacity below. Mirror it onto the document root (like --dialog-opacity) so
  // the flyout gets the exact same surface as the main menu — one class, one variable, both styled
  // together by any future change.
  useEffect(() => {
    document.documentElement.style.setProperty(
      "--context-menu-opacity",
      String(settings.contextMenuOpacity),
    );
  }, [settings.contextMenuOpacity]);

  // Mirror the launch preference into localStorage so the next launch's (synchronous) tab
  // restoration can read it before settings.toml has finished loading.
  useEffect(() => {
    saveStartupConfig({
      mode: settings.startupMode as StartupMode,
      homePath: settings.homePath,
    });
  }, [settings.startupMode, settings.homePath]);

  // Prepare the native-drag previews once (bundled fallback icon + rasterised type glyphs), so a
  // drag can pick its image synchronously.
  useEffect(() => {
    void prewarmDragIcon();
    void prewarmDragGlyphs();
  }, []);

  // The window launches hidden (tauri.conf visible:false) to avoid a blank-window flash while the
  // webview cold-starts and the first listing loads. Reveal it once settings and the initial
  // listing are ready so it appears fully painted. A fallback timer guarantees the window is never
  // left hidden if some load hangs.
  const windowShown = useRef(false);
  const revealWindow = useCallback(() => {
    if (windowShown.current) return;
    windowShown.current = true;
    const win = getCurrentWindow();
    void win.show();
    void win.setFocus();
  }, []);
  const contentReady = settingsReady && directory.ready;
  useEffect(() => {
    if (contentReady) revealWindow();
  }, [contentReady, revealWindow]);
  useEffect(() => {
    const fallback = window.setTimeout(revealWindow, 4000);
    return () => window.clearTimeout(fallback);
  }, [revealWindow]);

  // The OS/webview context menu is replaced by the app's own; suppress it everywhere.
  // Skipped in dev builds so right-click still offers "Inspect Element" for devtools.
  useEffect(() => {
    if (import.meta.env.DEV) return;
    const preventContextMenu = (event: MouseEvent) => event.preventDefault();
    document.addEventListener("contextmenu", preventContextMenu);
    return () =>
      document.removeEventListener("contextmenu", preventContextMenu);
  }, []);

  return (
    <StateProvider
      value={{
        fs,
        volumes: directory.volumes,
        setVolumes: directory.setVolumes,
        tabs: tabs.tabs,
        activeTabId: tabs.activeTabId,
        newTab: tabs.newTab,
        closeTab: tabs.closeTab,
        selectTab: tabs.selectTab,
        reorderTab: tabs.reorderTab,
        path: tabs.path,
        setPath: tabs.setPath,
        canGoBack: tabs.canGoBack,
        canGoForward: tabs.canGoForward,
        goBack: tabs.goBack,
        goForward: tabs.goForward,
        scrollRestoreKey: tabs.scrollRestoreKey,
        scrollPosition: tabs.scrollPosition,
        reportScrollPosition: tabs.reportScrollPosition,
        dirContent: directory.dirContent,
        contentPath: directory.contentPath,
        setDirContent: directory.setDirContent,
        accessDenied: directory.accessDenied,
        loadError: directory.loadError,
        loadingDir: directory.loadingDir,
        stalled: directory.stalled,
        view,
        setView,
        showHidden: settings.showHidden,
        toggleShowHidden,
        hideSystemRecents: settings.hideSystemRecents,
        toggleHideSystemRecents,
        showToasts: settings.showToasts,
        toggleShowToasts,
        zoom: zoom.zoom,
        zoomIn: zoom.zoomIn,
        zoomOut: zoom.zoomOut,
        setZoomTo: zoom.setZoomTo,
        defaultZoom: settings.defaultZoom,
        setDefaultZoom: (defaultZoom) => update({ defaultZoom }),
        gridIconSize: settings.gridIconSize,
        dateFormat: settings.dateFormat,
        setDateFormat: (dateFormat) => update({ dateFormat }),
        sidebarOpacity: settings.sidebarOpacity,
        setSidebarOpacity: (sidebarOpacity) => update({ sidebarOpacity }),
        sidebarWidth: settings.sidebarWidth,
        setSidebarWidth: (sidebarWidth) => update({ sidebarWidth }),
        startupMode: settings.startupMode as StartupMode,
        setStartupMode: (startupMode) => update({ startupMode }),
        homePath: settings.homePath,
        setHomePath: (homePath) => update({ homePath }),
        dragDropAction: settings.dragDropAction as DragDropAction,
        setDragDropAction: (dragDropAction) => update({ dragDropAction }),
        confirmDragDrop: settings.confirmDragDrop,
        toggleConfirmDragDrop,
        confirmDelete: settings.confirmDelete,
        clickableToasts: settings.clickableToasts,
        toggleClickableToasts,
        dragToExternalApps: settings.dragToExternalApps,
        toggleDragToExternalApps,
        previewImagesInApp: settings.previewImagesInApp,
        previewMarkdownInApp: settings.previewMarkdownInApp,
        openPreviewInWindow: settings.openPreviewInWindow,
        openPropertiesInWindow: settings.openPropertiesInWindow,
        remoteThumbnails: settings.remoteThumbnails,
        savingSettings,
        search: tabs.search,
        setSearch: tabs.setSearch,
        filters: tabs.filters,
        setFilters: tabs.setFilters,
        refreshDir: directory.refreshDir,
        infoPanelOpen: tabs.infoPanelOpen,
        toggleInfoPanel: tabs.toggleInfoPanel,
      }}
    >
      <ModalProvider>
        <SystemIconsProvider enabled={nativeStyle} glyphs={glyphSet}>
          <TagsProvider>
            <KeymapProvider>
              <HotkeyProvider>
                {/* Inside HotkeyProvider so the confirm dialog's Escape-to-close (a MODAL-scope
                  hotkey) and modal-scope suppression actually register. */}
                <ConfirmProvider>
                  {/* Archive compress/extract flows + options dialog. Inside ConfirmProvider so its
                    dialog shares the same modal/hotkey scope. */}
                  <CompressProvider>
                    {/* Custom folder picker (vs native Finder dialog); inside HotkeyProvider/ModalProvider
                  so its dialog gets MODAL-scope suppression and focus trapping like other dialogs. */}
                    <FolderPickerProvider
                      useCustom={settings.useCustomFolderPicker}
                    >
                      <FilePickerProvider
                        useCustom={settings.useCustomFolderPicker}
                        colorfulFileTypes={settings.colorfulFileTypes}
                      >
                        <ShortcutHelpProvider>
                          <OnboardingProvider>
                            <ChangelogProvider>
                              {/* Above SettingsProvider: the Phone access controls read it. */}
                              <RemoteProvider>
                                <SettingsProvider
                                  settings={settings}
                                  update={update}
                                >
                                  <div
                                    className={classNames(
                                      "App",
                                      sidebar.collapsed && "collapsed",
                                    )}
                                    // Expanded-column width; the collapsed rule overrides it (see index.css).
                                    style={
                                      {
                                        "--sidebar-width": `${settings.sidebarWidth}px`,
                                        // Alpha of the context-menu background (see ContextMenu.css); menus are
                                        // descendants of .App, so they inherit this override.
                                        "--context-menu-opacity":
                                          settings.contextMenuOpacity,
                                        // Alpha of the preview controls pill (see Preview.css); the pill is a
                                        // descendant of .App, so it inherits this override.
                                        "--preview-controls-opacity":
                                          settings.previewControlsOpacity,
                                      } as CSSProperties
                                    }
                                  >
                                    <SideBar
                                      collapsed={sidebar.collapsed}
                                      onToggle={sidebar.toggle}
                                    />
                                    {!sidebar.collapsed && (
                                      <SidebarResizeHandle />
                                    )}
                                    <AppContent />
                                  </div>
                                  {/* Welcome guide; inside SettingsProvider because its steps reuse the
                              settings controls, and it auto-opens once settings are hydrated. */}
                                  <OnboardingDialog
                                    settingsReady={settingsReady}
                                  />
                                  {/* Post-update "what's new" toast + changelog dialog. */}
                                  <ChangelogDialog
                                    settingsReady={settingsReady}
                                  />
                                  {/* Remote control: QR + SAS pairing dialog and the "a phone is
                              browsing" notice. */}
                                  <PairDeviceDialog />
                                  <RemoteIndicator />
                                </SettingsProvider>
                              </RemoteProvider>
                            </ChangelogProvider>
                          </OnboardingProvider>
                          <ShortcutsDialog />
                          <MenuBar />
                          <ToastStack
                            toasts={toasts}
                            onDismiss={dismissToast}
                          />
                          <DataChoices />
                        </ShortcutHelpProvider>
                      </FilePickerProvider>
                    </FolderPickerProvider>
                  </CompressProvider>
                </ConfirmProvider>
              </HotkeyProvider>
            </KeymapProvider>
          </TagsProvider>
        </SystemIconsProvider>
      </ModalProvider>
    </StateProvider>
  );
};

export default App;
