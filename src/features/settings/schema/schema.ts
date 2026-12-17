import {
  SIDEBAR_OPACITY_MIN,
  SIDEBAR_OPACITY_MAX,
  SIDEBAR_OPACITY_STEP,
  GRID_ICON_SIZE_MIN,
  GRID_ICON_SIZE_MAX,
  GRID_ICON_SIZE_STEP,
  DRAG_DROP_ACTION,
  THEME,
  UI_STYLE,
} from "@/shared/constants";
import { isMacPlatform } from "@/shared/keymap";
import { isWindowsPlatform } from "@/shared/utils";
import { t } from "@/lang";

import { ZOOM_OPTIONS } from "../components/SettingsDialog/constants";
import DateFormatControl from "../components/SettingsDialog/controls/DateFormatControl";
import DateFormatBelow from "../components/SettingsDialog/controls/DateFormatBelow";
import StartupControl from "../components/SettingsDialog/controls/StartupControl";
import StartupBelow from "../components/SettingsDialog/controls/StartupBelow";
import StorageControl from "../components/SettingsDialog/controls/StorageControl";
import StorageBelow from "../components/SettingsDialog/controls/StorageBelow";
import CleanupControl from "../components/SettingsDialog/controls/CleanupControl";
import CleanupBelow from "../components/SettingsDialog/controls/CleanupBelow";
import SizeIgnoresControl from "../components/SettingsDialog/controls/SizeIgnoresControl";
import SizeIgnoresBelow from "../components/SettingsDialog/controls/SizeIgnoresBelow";
import FileTypesControl from "../components/SettingsDialog/controls/FileTypesControl";
import FileTypesBelow from "../components/SettingsDialog/controls/FileTypesBelow";
import AccentControl from "../components/SettingsDialog/controls/AccentControl";
import FolderHandlerControl from "../components/SettingsDialog/controls/FolderHandlerControl";
import ContextActionsControl from "../components/SettingsDialog/controls/ContextActionsControl";
import ContextActionsBelow from "../components/SettingsDialog/controls/ContextActionsBelow";
import OnboardingReplayControl from "../components/SettingsDialog/controls/OnboardingReplayControl";
import UpdatesControl from "../components/SettingsDialog/controls/UpdatesControl";
import UpdatesBelow from "../components/SettingsDialog/controls/UpdatesBelow";
import ChangelogControl from "../components/SettingsDialog/controls/ChangelogControl";
import RemoteAccountControl from "../components/SettingsDialog/controls/RemoteAccountControl";
import RemoteAccountBelow from "../components/SettingsDialog/controls/RemoteAccountBelow";
import RemoteRootsControl from "../components/SettingsDialog/controls/RemoteRootsControl";
import RemoteRootsBelow from "../components/SettingsDialog/controls/RemoteRootsBelow";
import RemoteDevicesControl from "../components/SettingsDialog/controls/RemoteDevicesControl";
import RemoteDevicesBelow from "../components/SettingsDialog/controls/RemoteDevicesBelow";
import AnonymousUsageControl from "../components/SettingsDialog/controls/AnonymousUsageControl";

import { SETTINGS_SECTION } from "./sections";
import { SETTING_KIND, type SettingDescriptor } from "./types";

const percent = (fraction: number) =>
  t.settings.zoomPercent(Math.round(fraction * 100));

// The single source of truth for the settings UI. Each entry declares one setting: which section
// it lives in, its label/hint, and how it binds to a control. Adding a setting is one entry here
// (plus its AppSettings field + dictionary strings) — the dialog renders, searches, groups, and
// wires modified/reset generically from this list.
export const SETTINGS_SCHEMA: readonly SettingDescriptor[] = [
  // ── General ── behavior basics, launch, and OS integration.
  {
    kind: SETTING_KIND.CUSTOM,
    key: "startupMode",
    section: SETTINGS_SECTION.GENERAL,
    subsection: () => t.settings.subsections.startup,
    label: () => t.settings.startup,
    hint: () => t.settings.startupHint,
    Control: StartupControl,
    Below: StartupBelow,
    isModified: (settings, defaults) =>
      settings.startupMode !== defaults.startupMode ||
      settings.homePath !== defaults.homePath,
    reset: (update, defaults) =>
      update({
        startupMode: defaults.startupMode,
        homePath: defaults.homePath,
      }),
  },
  {
    kind: SETTING_KIND.TOGGLE,
    key: "showOnboarding",
    section: SETTINGS_SECTION.GENERAL,
    subsection: () => t.settings.subsections.startup,
    label: () => t.settings.showOnboarding,
    hint: () => t.settings.showOnboardingHint,
  },
  {
    kind: SETTING_KIND.CUSTOM,
    key: "onboardingReplay",
    section: SETTINGS_SECTION.GENERAL,
    subsection: () => t.settings.subsections.startup,
    label: () => t.settings.onboardingReplay,
    hint: () => t.settings.onboardingReplayHint,
    Control: OnboardingReplayControl,
    isModified: () => false,
    reset: () => {},
    noReset: true,
  },
  {
    kind: SETTING_KIND.TOGGLE,
    key: "checkForUpdates",
    section: SETTINGS_SECTION.GENERAL,
    subsection: () => t.settings.subsections.updates,
    label: () => t.settings.checkForUpdates,
    hint: () => t.settings.checkForUpdatesHint,
  },
  {
    kind: SETTING_KIND.CUSTOM,
    key: "updatesCheck",
    section: SETTINGS_SECTION.GENERAL,
    subsection: () => t.settings.subsections.updates,
    label: () => t.settings.updates,
    hint: () => t.settings.updatesHint,
    Control: UpdatesControl,
    Below: UpdatesBelow,
    isModified: () => false,
    reset: () => {},
    noReset: true,
  },
  {
    kind: SETTING_KIND.TOGGLE,
    key: "showChangelogAfterUpdate",
    section: SETTINGS_SECTION.GENERAL,
    subsection: () => t.settings.subsections.updates,
    label: () => t.settings.showChangelogAfterUpdate,
    hint: () => t.settings.showChangelogAfterUpdateHint,
  },
  {
    kind: SETTING_KIND.CUSTOM,
    key: "changelog",
    section: SETTINGS_SECTION.GENERAL,
    subsection: () => t.settings.subsections.updates,
    label: () => t.settings.changelog,
    hint: () => t.settings.changelogHint,
    Control: ChangelogControl,
    isModified: () => false,
    reset: () => {},
    noReset: true,
  },
  {
    kind: SETTING_KIND.TOGGLE,
    key: "activateNewTabs",
    section: SETTINGS_SECTION.GENERAL,
    subsection: () => t.settings.subsections.tabs,
    label: () => t.settings.activateNewTabs,
    hint: () => t.settings.activateNewTabsHint,
  },
  // macOS integration. OS state (Launch Services), not an AppSettings field: the control reads/
  // writes it live, so it's never "modified" and has no reset (synthetic key).
  {
    kind: SETTING_KIND.CUSTOM,
    key: "defaultFolderHandler",
    section: SETTINGS_SECTION.GENERAL,
    subsection: () => t.settings.subsections.systemIntegration,
    label: () => t.settings.folderHandler,
    hint: () => t.settings.folderHandlerHint,
    Control: FolderHandlerControl,
    isModified: () => false,
    reset: () => {},
  },
  {
    kind: SETTING_KIND.TOGGLE,
    key: "useCustomFolderPicker",
    section: SETTINGS_SECTION.GENERAL,
    subsection: () => t.settings.subsections.systemIntegration,
    label: () => t.settings.useCustomFolderPicker,
    hint: () => t.settings.useCustomFolderPickerHint,
  },
  {
    kind: SETTING_KIND.TOGGLE,
    key: "showSystemStats",
    section: SETTINGS_SECTION.GENERAL,
    subsection: () => t.settings.subsections.statusBar,
    label: () => t.settings.showSystemStats,
    hint: () => t.settings.showSystemStatsHint,
  },
  {
    // Consent for anonymous usage counts; binds to no AppSettings key (see AnonymousUsageControl).
    kind: SETTING_KIND.CUSTOM,
    key: "anonymousUsage",
    section: SETTINGS_SECTION.GENERAL,
    subsection: () => t.settings.subsections.privacy,
    label: () => t.settings.anonymousUsage,
    hint: () => t.settings.anonymousUsageHint,
    Control: AnonymousUsageControl,
    isModified: () => false,
    reset: () => {},
    noReset: true,
  },
  // ── Appearance ── everything visual (theme, accent, zoom, dates, sidebar). Declared in
  // subsection order — Theme & colour, Layout & format, Transparency — because the dialog renders
  // subsections in first-seen order (see groupBySubsection).
  {
    kind: SETTING_KIND.SELECT,
    key: "theme",
    section: SETTINGS_SECTION.APPEARANCE,
    subsection: () => t.settings.subsections.theme,
    label: () => t.settings.theme,
    hint: () => t.settings.themeHint,
    options: () => [
      { value: THEME.SYSTEM, label: t.settings.themeSystem },
      { value: THEME.LIGHT, label: t.settings.themeLight },
      { value: THEME.DARK, label: t.settings.themeDark },
    ],
  },
  // Style: Sito, the OS's own look where there is one (macOS, Windows) and the Windows Explorer look
  // everywhere else. On Windows "native" already is the Windows look, so it isn't offered twice.
  {
    kind: SETTING_KIND.SELECT,
    key: "uiStyle",
    section: SETTINGS_SECTION.APPEARANCE,
    subsection: () => t.settings.subsections.theme,
    label: () => t.settings.uiStyle,
    hint: () => t.settings.uiStyleHint,
    options: () => [
      { value: UI_STYLE.SITO, label: t.settings.uiStyleSito },
      ...(isMacPlatform()
        ? [{ value: UI_STYLE.NATIVE, label: t.settings.uiStyleNative }]
        : []),
      isWindowsPlatform()
        ? { value: UI_STYLE.NATIVE, label: t.settings.uiStyleWindows }
        : { value: UI_STYLE.WINDOWS, label: t.settings.uiStyleWindows },
    ],
  },
  {
    kind: SETTING_KIND.CUSTOM,
    key: "accentColor",
    section: SETTINGS_SECTION.APPEARANCE,
    subsection: () => t.settings.subsections.theme,
    label: () => t.settings.accent,
    hint: () => t.settings.accentHint,
    Control: AccentControl,
    isModified: (settings, defaults) =>
      settings.accentColor !== defaults.accentColor,
    reset: (update, defaults) => update({ accentColor: defaults.accentColor }),
  },
  {
    kind: SETTING_KIND.SELECT,
    key: "defaultZoom",
    section: SETTINGS_SECTION.APPEARANCE,
    subsection: () => t.settings.subsections.layout,
    label: () => t.settings.defaultZoom,
    hint: () => t.settings.defaultZoomHint,
    options: () =>
      ZOOM_OPTIONS.map((zoom) => ({
        value: String(zoom),
        label: percent(zoom),
      })),
    toValue: Number,
  },
  // Finder-style "Icon size" (View Options): scales the grid tile and its icon without being a
  // conceptual zoom of the whole view — the per-folder zoom stays separate and multiplies on top.
  {
    kind: SETTING_KIND.RANGE,
    key: "gridIconSize",
    section: SETTINGS_SECTION.APPEARANCE,
    subsection: () => t.settings.subsections.layout,
    label: () => t.settings.gridIconSize,
    hint: () => t.settings.gridIconSizeHint,
    min: GRID_ICON_SIZE_MIN,
    max: GRID_ICON_SIZE_MAX,
    step: GRID_ICON_SIZE_STEP,
    format: (size) => percent(size),
  },
  {
    kind: SETTING_KIND.TOGGLE,
    key: "zoomWithModifierWheel",
    section: SETTINGS_SECTION.APPEARANCE,
    subsection: () => t.settings.subsections.layout,
    label: () => t.settings.zoomWithModifierWheel,
    hint: () => t.settings.zoomWithModifierWheelHint,
  },
  {
    kind: SETTING_KIND.CUSTOM,
    key: "dateFormat",
    section: SETTINGS_SECTION.APPEARANCE,
    subsection: () => t.settings.subsections.layout,
    label: () => t.settings.dateFormat,
    hint: () => t.settings.dateFormatHint,
    Control: DateFormatControl,
    Below: DateFormatBelow,
    isModified: (settings, defaults) =>
      settings.dateFormat !== defaults.dateFormat,
    reset: (update, defaults) => update({ dateFormat: defaults.dateFormat }),
  },
  {
    kind: SETTING_KIND.TOGGLE,
    key: "showVolumeSize",
    section: SETTINGS_SECTION.APPEARANCE,
    subsection: () => t.settings.subsections.layout,
    label: () => t.settings.showVolumeSize,
    hint: () => t.settings.showVolumeSizeHint,
  },
  // Customizable toolbar (HIG): hide the PathBar groups you don't use. The path field and search
  // always stay — the search hotkey focuses that field.
  {
    kind: SETTING_KIND.TOGGLE,
    key: "showToolbarNavigation",
    section: SETTINGS_SECTION.APPEARANCE,
    subsection: () => t.settings.subsections.toolbar,
    label: () => t.settings.toolbarNavigation,
    hint: () => t.settings.toolbarNavigationHint,
  },
  {
    kind: SETTING_KIND.TOGGLE,
    key: "showToolbarHome",
    section: SETTINGS_SECTION.APPEARANCE,
    subsection: () => t.settings.subsections.toolbar,
    label: () => t.settings.toolbarHome,
    hint: () => t.settings.toolbarHomeHint,
  },
  {
    kind: SETTING_KIND.TOGGLE,
    key: "showToolbarViews",
    section: SETTINGS_SECTION.APPEARANCE,
    subsection: () => t.settings.subsections.toolbar,
    label: () => t.settings.toolbarViews,
    hint: () => t.settings.toolbarViewsHint,
  },
  {
    kind: SETTING_KIND.TOGGLE,
    key: "showToolbarInfo",
    section: SETTINGS_SECTION.APPEARANCE,
    subsection: () => t.settings.subsections.toolbar,
    label: () => t.settings.toolbarInfo,
    hint: () => t.settings.toolbarInfoHint,
  },
  {
    kind: SETTING_KIND.RANGE,
    key: "sidebarOpacity",
    section: SETTINGS_SECTION.APPEARANCE,
    subsection: () => t.settings.subsections.transparency,
    label: () => t.settings.sidebarTransparency,
    hint: () => t.settings.sidebarTransparencyHint,
    min: SIDEBAR_OPACITY_MIN,
    max: SIDEBAR_OPACITY_MAX,
    step: SIDEBAR_OPACITY_STEP,
    // UI is transparency (0 = solid, 1 = see-through); stored value is the inverse opacity.
    toSlider: (opacity) => SIDEBAR_OPACITY_MAX - opacity,
    fromSlider: (transparency) => SIDEBAR_OPACITY_MAX - transparency,
    format: (opacity) => percent(SIDEBAR_OPACITY_MAX - opacity),
  },
  {
    kind: SETTING_KIND.RANGE,
    key: "contextMenuOpacity",
    section: SETTINGS_SECTION.APPEARANCE,
    subsection: () => t.settings.subsections.transparency,
    label: () => t.settings.contextMenuTransparency,
    hint: () => t.settings.contextMenuTransparencyHint,
    // Same 0..1 range/step as the sidebar; shown inverted as transparency.
    min: SIDEBAR_OPACITY_MIN,
    max: SIDEBAR_OPACITY_MAX,
    step: SIDEBAR_OPACITY_STEP,
    toSlider: (opacity) => SIDEBAR_OPACITY_MAX - opacity,
    fromSlider: (transparency) => SIDEBAR_OPACITY_MAX - transparency,
    format: (opacity) => percent(SIDEBAR_OPACITY_MAX - opacity),
  },
  {
    kind: SETTING_KIND.RANGE,
    key: "previewControlsOpacity",
    section: SETTINGS_SECTION.APPEARANCE,
    subsection: () => t.settings.subsections.transparency,
    label: () => t.settings.previewControlsTransparency,
    hint: () => t.settings.previewControlsTransparencyHint,
    // Same 0..1 range/step as the sidebar; shown inverted as transparency.
    min: SIDEBAR_OPACITY_MIN,
    max: SIDEBAR_OPACITY_MAX,
    step: SIDEBAR_OPACITY_STEP,
    toSlider: (opacity) => SIDEBAR_OPACITY_MAX - opacity,
    fromSlider: (transparency) => SIDEBAR_OPACITY_MAX - transparency,
    format: (opacity) => percent(SIDEBAR_OPACITY_MAX - opacity),
  },
  {
    kind: SETTING_KIND.RANGE,
    key: "dialogOpacity",
    section: SETTINGS_SECTION.APPEARANCE,
    subsection: () => t.settings.subsections.transparency,
    label: () => t.settings.dialogTransparency,
    hint: () => t.settings.dialogTransparencyHint,
    // Same 0..1 range/step as the sidebar; shown inverted as transparency.
    min: SIDEBAR_OPACITY_MIN,
    max: SIDEBAR_OPACITY_MAX,
    step: SIDEBAR_OPACITY_STEP,
    toSlider: (opacity) => SIDEBAR_OPACITY_MAX - opacity,
    fromSlider: (transparency) => SIDEBAR_OPACITY_MAX - transparency,
    format: (opacity) => percent(SIDEBAR_OPACITY_MAX - opacity),
  },

  // ── Files ── how files are treated: their types, previews, sizes, menus, drag & drop, deletion.
  {
    kind: SETTING_KIND.TOGGLE,
    key: "showHidden",
    section: SETTINGS_SECTION.FILES,
    subsection: () => t.settings.subsections.filesFolders,
    label: () => t.settings.showHidden,
    hint: () => t.settings.showHiddenHint,
  },
  {
    kind: SETTING_KIND.TOGGLE,
    key: "rememberScrollOnUp",
    section: SETTINGS_SECTION.FILES,
    subsection: () => t.settings.subsections.filesFolders,
    label: () => t.settings.rememberScrollOnUp,
    hint: () => t.settings.rememberScrollOnUpHint,
  },
  {
    kind: SETTING_KIND.TOGGLE,
    key: "hideSystemRecents",
    section: SETTINGS_SECTION.FILES,
    subsection: () => t.settings.subsections.filesFolders,
    label: () => t.settings.hideSystemRecents,
    hint: () => t.settings.hideSystemRecentsHint,
  },
  {
    kind: SETTING_KIND.TOGGLE,
    key: "colorfulFileTypes",
    section: SETTINGS_SECTION.FILES,
    subsection: () => t.settings.subsections.fileTypes,
    label: () => t.settings.colorfulFileTypes,
    hint: () => t.settings.colorfulFileTypesHint,
  },
  {
    kind: SETTING_KIND.CUSTOM,
    key: "fileTypeExtensions",
    section: SETTINGS_SECTION.FILES,
    subsection: () => t.settings.subsections.fileTypes,
    label: () => t.settings.fileTypes,
    hint: () => t.settings.fileTypesHint,
    Control: FileTypesControl,
    Below: FileTypesBelow,
    isModified: (settings, defaults) =>
      JSON.stringify(settings.fileTypeExtensions) !==
        JSON.stringify(defaults.fileTypeExtensions) ||
      JSON.stringify(settings.quickLookThumbnailExtensions) !==
        JSON.stringify(defaults.quickLookThumbnailExtensions),
    reset: (update, defaults) =>
      update({
        fileTypeExtensions: structuredClone(defaults.fileTypeExtensions),
        quickLookThumbnailExtensions: [
          ...defaults.quickLookThumbnailExtensions,
        ],
      }),
  },
  {
    kind: SETTING_KIND.TOGGLE,
    key: "previewImagesInApp",
    section: SETTINGS_SECTION.FILES,
    subsection: () => t.settings.subsections.previews,
    label: () => t.settings.previewImagesInApp,
    hint: () => t.settings.previewImagesInAppHint,
  },
  {
    kind: SETTING_KIND.TOGGLE,
    key: "previewMarkdownInApp",
    section: SETTINGS_SECTION.FILES,
    subsection: () => t.settings.subsections.previews,
    label: () => t.settings.previewMarkdownInApp,
    hint: () => t.settings.previewMarkdownInAppHint,
  },
  {
    kind: SETTING_KIND.TOGGLE,
    key: "openPreviewInWindow",
    section: SETTINGS_SECTION.FILES,
    subsection: () => t.settings.subsections.previews,
    label: () => t.settings.openPreviewInWindow,
    hint: () => t.settings.openPreviewInWindowHint,
  },
  {
    kind: SETTING_KIND.TOGGLE,
    key: "openPropertiesInWindow",
    section: SETTINGS_SECTION.FILES,
    subsection: () => t.settings.subsections.previews,
    label: () => t.settings.openPropertiesInWindow,
    hint: () => t.settings.openPropertiesInWindowHint,
  },
  {
    kind: SETTING_KIND.TOGGLE,
    key: "showFolderSizes",
    section: SETTINGS_SECTION.FILES,
    subsection: () => t.settings.subsections.folderSizes,
    label: () => t.settings.showFolderSizes,
    hint: () => t.settings.showFolderSizesHint,
    // Walking every folder can spike CPU on large directories — confirm before enabling.
    confirmOn: {
      title: () => t.settings.showFolderSizesConfirmTitle,
      message: () => t.settings.showFolderSizesConfirmMessage,
    },
  },
  {
    kind: SETTING_KIND.CUSTOM,
    key: "sizeIgnores",
    section: SETTINGS_SECTION.FILES,
    subsection: () => t.settings.subsections.folderSizes,
    label: () => t.settings.sizeIgnores,
    hint: () => t.settings.sizeIgnoresHint,
    Control: SizeIgnoresControl,
    Below: SizeIgnoresBelow,
    isModified: (settings, defaults) =>
      settings.sizeIgnores.join("\n") !== defaults.sizeIgnores.join("\n"),
    reset: (update, defaults) =>
      update({ sizeIgnores: [...defaults.sizeIgnores] }),
  },
  {
    kind: SETTING_KIND.CUSTOM,
    key: "contextActions",
    section: SETTINGS_SECTION.FILES,
    subsection: () => t.settings.subsections.contextMenu,
    label: () => t.settings.contextActions,
    hint: () => t.settings.contextActionsHint,
    Control: ContextActionsControl,
    Below: ContextActionsBelow,
    noReset: true,
    isModified: () => false,
    reset: () => {},
  },
  {
    kind: SETTING_KIND.SELECT,
    key: "dragDropAction",
    section: SETTINGS_SECTION.FILES,
    subsection: () => t.settings.subsections.dragDrop,
    label: () => t.settings.dragDrop,
    hint: () => t.settings.dragDropHint,
    options: () => [
      { value: DRAG_DROP_ACTION.MOVE, label: t.settings.dragDropMove },
      { value: DRAG_DROP_ACTION.COPY, label: t.settings.dragDropCopy },
    ],
  },
  {
    kind: SETTING_KIND.TOGGLE,
    key: "confirmDragDrop",
    section: SETTINGS_SECTION.FILES,
    subsection: () => t.settings.subsections.dragDrop,
    label: () => t.settings.confirmDragDrop,
    hint: () => t.settings.confirmDragDropHint,
  },
  {
    kind: SETTING_KIND.TOGGLE,
    key: "dragToExternalApps",
    section: SETTINGS_SECTION.FILES,
    subsection: () => t.settings.subsections.dragDrop,
    label: () => t.settings.dragToExternalApps,
    hint: () => t.settings.dragToExternalAppsHint,
  },
  {
    kind: SETTING_KIND.TOGGLE,
    key: "confirmDelete",
    section: SETTINGS_SECTION.FILES,
    subsection: () => t.settings.subsections.deletion,
    label: () => t.settings.confirmDelete,
    hint: () => t.settings.confirmDeleteHint,
  },
  // Confirming before overwriting an exported settings.toml belongs with the other file-operation
  // confirmations, even though the export itself is triggered from this dialog's toolbar.
  {
    kind: SETTING_KIND.TOGGLE,
    key: "confirmExportOverwrite",
    section: SETTINGS_SECTION.FILES,
    subsection: () => t.settings.subsections.importExport,
    label: () => t.settings.confirmExportOverwrite,
    hint: () => t.settings.confirmExportOverwriteHint,
  },

  // ── Remote ── SSH/SFTP connection behaviour.
  {
    kind: SETTING_KIND.TOGGLE,
    key: "remoteThumbnails",
    section: SETTINGS_SECTION.REMOTE,
    label: () => t.settings.remoteThumbnails,
    hint: () => t.settings.remoteThumbnailsHint,
  },
  // Phone access (remote control, plans/REMOTE_CONTROL_PLAN.md). The account, shared folders and
  // paired phones live in the OS keychain and remote.toml, not settings.toml, so their rows are
  // never "modified" and have no reset.
  {
    kind: SETTING_KIND.TOGGLE,
    key: "remoteEnabled",
    section: SETTINGS_SECTION.REMOTE,
    subsection: () => t.settings.subsections.remoteControl,
    label: () => t.settings.remoteEnabled,
    hint: () => t.settings.remoteEnabledHint,
    // No reset gutter, so the whole Phone access group lines up (the account, folder and phone
    // rows have nothing to reset). Both default to off, so the toggle itself is the reset.
    noReset: true,
  },
  {
    kind: SETTING_KIND.CUSTOM,
    key: "remoteAccount",
    section: SETTINGS_SECTION.REMOTE,
    subsection: () => t.settings.subsections.remoteControl,
    label: () => t.settings.remoteAccount,
    hint: () => t.settings.remoteAccountHint,
    Control: RemoteAccountControl,
    Below: RemoteAccountBelow,
    isModified: () => false,
    reset: () => {},
    noReset: true,
  },
  {
    kind: SETTING_KIND.CUSTOM,
    key: "remoteRoots",
    section: SETTINGS_SECTION.REMOTE,
    subsection: () => t.settings.subsections.remoteControl,
    label: () => t.settings.remoteRoots,
    hint: () => t.settings.remoteRootsHint,
    Control: RemoteRootsControl,
    Below: RemoteRootsBelow,
    isModified: () => false,
    reset: () => {},
    noReset: true,
  },
  {
    kind: SETTING_KIND.TOGGLE,
    key: "remoteShowHidden",
    section: SETTINGS_SECTION.REMOTE,
    subsection: () => t.settings.subsections.remoteControl,
    label: () => t.settings.remoteShowHidden,
    hint: () => t.settings.remoteShowHiddenHint,
    // No reset gutter, so the whole Phone access group lines up (the account, folder and phone
    // rows have nothing to reset). Both default to off, so the toggle itself is the reset.
    noReset: true,
  },
  {
    kind: SETTING_KIND.CUSTOM,
    key: "remoteDevices",
    section: SETTINGS_SECTION.REMOTE,
    subsection: () => t.settings.subsections.remoteControl,
    label: () => t.settings.remoteDevices,
    hint: () => t.settings.remoteDevicesHint,
    Control: RemoteDevicesControl,
    Below: RemoteDevicesBelow,
    isModified: () => false,
    reset: () => {},
    noReset: true,
  },

  // ── Notifications ──
  {
    kind: SETTING_KIND.TOGGLE,
    key: "showToasts",
    section: SETTINGS_SECTION.NOTIFICATIONS,
    subsection: () => t.settings.subsections.toasts,
    label: () => t.settings.showToasts,
    hint: () => t.settings.showToastsHint,
  },
  {
    kind: SETTING_KIND.TOGGLE,
    key: "clickableToasts",
    section: SETTINGS_SECTION.NOTIFICATIONS,
    subsection: () => t.settings.subsections.toasts,
    label: () => t.settings.clickableToasts,
    hint: () => t.settings.clickableToastsHint,
  },

  // ── Storage ── disk usage: the app's own footprint, then the user's cleanup watch list.

  // Informational: the app's on-disk footprint and where it lives. Binds to no AppSettings field
  // (synthetic key), so it's never "modified" and has no reset.
  {
    kind: SETTING_KIND.CUSTOM,
    key: "appStorage",
    section: SETTINGS_SECTION.STORAGE,
    label: () => t.settings.storage,
    hint: () => t.settings.storageHint,
    Control: StorageControl,
    Below: StorageBelow,
    isModified: () => false,
    reset: () => {},
    // Informational only — never resettable, so drop the reset gutter that would otherwise
    // left-indent this row out of line with the full-width storage panel below it.
    noReset: true,
  },

  // The user's own watch list: folders whose size they want to keep an eye on and reclaim
  // periodically (dependency caches, build output, launcher leftovers). Persisted in cleanup.toml,
  // not settings.toml, so this binds to no AppSettings field (synthetic key) and has nothing to
  // reset.
  {
    kind: SETTING_KIND.CUSTOM,
    key: "cleanupTargets",
    section: SETTINGS_SECTION.STORAGE,
    label: () => t.settings.cleanup,
    hint: () => t.settings.cleanupHint,
    Control: CleanupControl,
    Below: CleanupBelow,
    isModified: () => false,
    reset: () => {},
    noReset: true,
  },
];
