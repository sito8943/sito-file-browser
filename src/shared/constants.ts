import { DEFAULT_FILE_TYPE_EXTENSIONS } from "@sito/file-icons";

import { isMacPlatform } from "@/shared/keymap/utils";

import type { AppSettings } from "@/shared/services/api";

// Recommended folder-size exclusions on macOS: OS-generated junk (Finder metadata, AppleDouble
// forks, Spotlight/Trash/Versions/FSEvents stores, WidgetKit timeline caches, localization
// markers, Windows-share droppings) that never holds user content and only inflates size totals. Seeded as the default so new users get sensible exclusions out of the box. Mirrors
// default_size_ignores() in functions/settings.rs (must stay in sync). Empty on other platforms.
export const MACOS_SIZE_IGNORES = [
  ".DS_Store",
  "._*",
  ".Spotlight-V100",
  ".Trashes",
  ".DocumentRevisions-V100",
  ".apdisk",
  ".fseventsd",
  "com.apple.chrono",
  ".localized",
  ".AppleDouble",
  "Thumbs.db",
  "desktop.ini",
];

// SVG renders natively in the webview's <img>, so it skips the Rust thumbnail pipeline (the
// `image` crate can't rasterise SVG) and is drawn straight from the file — see useEntryThumbnail.
export const SVG_FORMAT = "svg";

export const VIEW_MODE = {
  GRID: "grid",
  LIST: "list",
  // Finder-style column (Miller) view: the ancestors of the current folder side by side, the
  // current folder as the active column and the selected folder's contents as a trailing column.
  COLUMN: "column",
} as const;

// Sentinel "path" for the Finder-style Recents view. Not a real directory — the directory loader
// special-cases it to fetch recent files instead of reading a folder.
export const RECENTS = "recents://";

// Sentinel "path" prefix for a Finder tag view (e.g. "tags://Red"). Like RECENTS, not a real
// directory — the loader fetches the tagged files instead. See tagsPath / tagFromPath / isTagsPath.
export const TAGS_PREFIX = "tags://";

// Finder tag colour indices — the byte stored after the tag name in the xattr (`Name\nIndex`).
// 0 = no colour; 1..=7 are the standard Finder colours. Shared by the directory (dots, picker)
// and the sidebar (tag filter), so it lives here rather than in one feature.
export const TAG_COLOR = {
  NONE: 0,
  GRAY: 1,
  GREEN: 2,
  PURPLE: 3,
  BLUE: 4,
  YELLOW: 5,
  RED: 6,
  ORANGE: 7,
} as const;

export type TagColor = (typeof TAG_COLOR)[keyof typeof TAG_COLOR];

// CSS modifier class per colour index (array position = the index), driving the --color-tag-*
// styling. Index 0 is the uncoloured (hollow) dot.
export const TAG_COLOR_CLASS = [
  "none",
  "gray",
  "green",
  "purple",
  "blue",
  "yellow",
  "red",
  "orange",
] as const;

// System Trash directory name (relative to home on macOS/Linux). Used to detect when the user is
// browsing the Trash so the entry menu offers Restore instead of Move-to-Trash.
export const TRASH_DIR_NAME = ".Trash";

export type ViewMode = (typeof VIEW_MODE)[keyof typeof VIEW_MODE];

// Directory zoom: a CSS `zoom` multiplier applied to the entries area. 1 = 100%.
export const ZOOM_MIN = 0.75;
export const ZOOM_MAX = 5;
export const ZOOM_STEP = 0.25;
export const ZOOM_DEFAULT = 1;

// Grid icon size: a multiplier on the grid tile (and its icon), independent of the per-folder
// zoom — the Finder "Icon size" slider (View Options). 1 = the default 76px tile.
export const GRID_ICON_SIZE_MIN = 0.5;
export const GRID_ICON_SIZE_MAX = 4;
export const GRID_ICON_SIZE_STEP = 0.05;
export const DEFAULT_GRID_ICON_SIZE = 1;

// User-adjustable sidebar background opacity (alpha of --color-background-sidebar). 0 = fully
// transparent (the window/material shows through), 1 = opaque.
export const SIDEBAR_OPACITY_MIN = 0;
export const SIDEBAR_OPACITY_MAX = 1;
export const SIDEBAR_OPACITY_STEP = 0.05;
export const DEFAULT_SIDEBAR_OPACITY = 0.85;

// User-adjustable context-menu background opacity (alpha of the popover surface). Same 0..1 range
// and step as the sidebar; 0 = fully transparent (only the blur shows), 1 = opaque.
export const DEFAULT_CONTEXT_MENU_OPACITY = 0.5;

// User-adjustable opacity of the preview floating-controls pill (alpha of the popover surface).
// Same 0..1 range and step as the sidebar; 0 = fully transparent (only the blur shows).
export const DEFAULT_PREVIEW_CONTROLS_OPACITY = 0.5;

// User-adjustable dialog (modal) background opacity — Preview, Confirmation, Properties, Settings,
// etc. Same 0..1 range and step as the sidebar; 0 = fully transparent (only the blur shows).
export const DEFAULT_DIALOG_OPACITY = 0.85;

// User-adjustable sidebar width (px), the expanded grid column. Dragging the right edge clamps
// between MIN and MAX; the collapsed rail keeps its own fixed width. DEFAULT matches the
// --size-sidebar-expanded token (theme.css) so first launch looks unchanged.
export const SIDEBAR_WIDTH_MIN = 180;
export const SIDEBAR_WIDTH_MAX = 400;
export const DEFAULT_SIDEBAR_WIDTH = 220;

// Sentinel date-format value meaning "use the OS locale's date-time string" (Date.toLocaleString).
// Any other value is a token pattern (YYYY, MM, DD, HH, …) interpreted by formatDate.
export const DATE_FORMAT_LOCALE = "locale";

// Default date format before the user picks one: the system locale (preserves prior behavior).
export const DEFAULT_DATE_FORMAT = DATE_FORMAT_LOCALE;

// What the app opens on launch. RESTORE reopens the previous tab session; VOLUMES starts a
// fresh session at the Volumes view; HOME starts a fresh session at a user-picked folder.
export const STARTUP_MODE = {
  RESTORE: "restore",
  VOLUMES: "volumes",
  HOME: "home",
} as const;

export type StartupMode = (typeof STARTUP_MODE)[keyof typeof STARTUP_MODE];

// Default before the user picks: restore the previous session (preserves prior behavior).
export const DEFAULT_STARTUP_MODE: StartupMode = STARTUP_MODE.RESTORE;

// App colour theme. SYSTEM follows the OS light/dark preference; LIGHT/DARK force one.
export const THEME = {
  SYSTEM: "system",
  LIGHT: "light",
  DARK: "dark",
} as const;

export type Theme = (typeof THEME)[keyof typeof THEME];

// Default: follow the system appearance.
export const DEFAULT_THEME: Theme = THEME.SYSTEM;

// Accent colour drives focus rings, links and interactive highlights. Values double as
// the data-accent attribute on <html> and select the matching palette in theme.css (keep in sync).
export const ACCENT = {
  // macOS only: follow the accent picked in System Settings (WebKit's -apple-system-control-accent,
  // live). Off macOS it falls back to BLUE (see useAccent).
  SYSTEM: "system",
  BLUE: "blue",
  NAVY: "navy",
  RED: "red",
  TEAL: "teal",
  GOLD: "gold",
} as const;

export type Accent = (typeof ACCENT)[keyof typeof ACCENT];

// A settings swatch. `rgb` mirrors --color-accent-rgb in theme.css so the preview swatches match the
// live tokens without re-reading CSS; null for SYSTEM, whose colour only the OS knows (the swatch
// paints the system keyword in CSS instead).
export type AccentSwatch = { value: Accent; rgb: string | null };

// Ordered for the settings swatch row (fixed palette, every platform).
export const ACCENTS: readonly AccentSwatch[] = [
  { value: ACCENT.BLUE, rgb: "59, 130, 246" },
  { value: ACCENT.NAVY, rgb: "42, 94, 168" },
  { value: ACCENT.RED, rgb: "224, 74, 80" },
  { value: ACCENT.TEAL, rgb: "20, 160, 135" },
  { value: ACCENT.GOLD, rgb: "201, 144, 43" },
];

// macOS swatch row: the system accent first, then the fixed palette.
export const MAC_ACCENTS: readonly AccentSwatch[] = [
  { value: ACCENT.SYSTEM, rgb: null },
  ...ACCENTS,
];

// Default: the palette's blue accent.
export const DEFAULT_ACCENT: Accent = ACCENT.BLUE;

// Interface style. SITO is the app's own look on every OS; NATIVE follows the host OS's design
// language (macOS only for now: system font and AppKit-style selection — see the data-style="mac"
// block in theme.css). Features are identical in both; only tokens change. The accent stays its own
// setting (ACCENT.SYSTEM follows the macOS accent).
export const UI_STYLE = {
  SITO: "sito",
  NATIVE: "native",
  // Windows 11 File Explorer look on any platform (NATIVE resolves to it on Windows).
  WINDOWS: "windows",
} as const;

export type UiStyle = (typeof UI_STYLE)[keyof typeof UI_STYLE];

// Value of the data-style attribute on <html> per resolved native platform (see useUiStyle).
export const UI_STYLE_ATTRIBUTE = {
  MAC: "mac",
  WINDOWS: "windows",
} as const;

export type UiStyleAttribute =
  (typeof UI_STYLE_ATTRIBUTE)[keyof typeof UI_STYLE_ATTRIBUTE];

// Icon set drawn in place of Font Awesome by the platform look (see Icon): SF Symbols rendered by
// macOS, or Segoe Fluent Icons glyphs from the Windows system font.
export const GLYPH_SET = {
  SF_SYMBOLS: "sf-symbols",
  FLUENT: "fluent",
} as const;

export type GlyphSet = (typeof GLYPH_SET)[keyof typeof GLYPH_SET];

// Default: the app's own look (preserves the current appearance on upgrade).
export const DEFAULT_UI_STYLE: UiStyle = UI_STYLE.SITO;

// macOS sidebar sizes (NSTableViewDefaultSizeMode), mirrored on <html> as data-sidebar-size in the
// native style so theme.css sizes sidebar rows like Finder. Values match functions/system.rs.
export const SIDEBAR_SIZE = {
  SMALL: "small",
  MEDIUM: "medium",
  LARGE: "large",
} as const;

export type SidebarSize = (typeof SIDEBAR_SIZE)[keyof typeof SIDEBAR_SIZE];

// System icon keys (native style): SF Symbols for interface glyphs on macOS, Finder (macOS) or shell
// (Windows) icons for entries. Prefixes mirror the key grammar in functions/system_icons.rs (keep in sync).
export const SYSTEM_ICON_KEY = {
  SYMBOL: "symbol:",
  TYPE: "type:",
  PATH: "path:",
} as const;

// Uniform types for Finder's generic folder and generic document (no extension) icons. Windows maps
// both to its generic folder and file icons (functions/system_icons.rs).
export const SYSTEM_ICON_FOLDER_TYPE = "public.folder";
export const SYSTEM_ICON_DOCUMENT_TYPE = "public.data";

// Rendered edge in px. Symbols are masks drawn at text size, so 64 stays crisp at 2x up to 32px;
// entry icons cover the largest grid tile at 2x.
export const SYSTEM_SYMBOL_SIZE = 64;
export const SYSTEM_ENTRY_ICON_SIZE = 256;

// Folder extensions macOS shows as a single item with its own icon (an app, a library…), so their
// Finder icon is fetched per item instead of the generic folder.
export const SYSTEM_ICON_BUNDLE_EXTENSIONS: ReadonlySet<string> = new Set([
  "app",
  "bundle",
  "framework",
  "plugin",
  "prefpane",
  "appex",
  "photoslibrary",
  "musiclibrary",
  "tvlibrary",
  "rtfd",
]);

// Local folders up to this depth (/Users/me/Documents = 3) get their own Finder icon: it covers the
// special home and system folders (Desktop, Downloads, Applications, …) without rendering one icon
// per ordinary folder.
export const SYSTEM_ICON_SPECIAL_FOLDER_DEPTH = 3;
// Same on Windows, where the drive is a segment of its own (C:\Users\me\Documents = 4).
export const SYSTEM_ICON_SPECIAL_FOLDER_DEPTH_WINDOWS = 4;

// File extensions Windows draws with an icon of their own (embedded in the file or its target), so
// their shell icon is fetched per item instead of per type.
export const SYSTEM_ICON_PER_FILE_EXTENSIONS_WINDOWS: ReadonlySet<string> =
  new Set(["exe", "lnk", "ico", "url", "msc", "cpl", "scr", "appref-ms"]);

// What dragging entries onto a folder does: MOVE them there, or COPY them there.
export const DRAG_DROP_ACTION = {
  MOVE: "move",
  COPY: "copy",
} as const;

export type DragDropAction =
  (typeof DRAG_DROP_ACTION)[keyof typeof DRAG_DROP_ACTION];

// Default: move (matches most file managers).
export const DEFAULT_DRAG_DROP_ACTION: DragDropAction = DRAG_DROP_ACTION.MOVE;

// Where a user-defined context-menu process action is eligible to appear. DIRECTORY is the empty
// floor/current folder, FOLDER is a child folder entry, and FILE can additionally be filtered by
// extension. These values persist in context_menu.toml and mirror context_menu.rs.
export const CUSTOM_ACTION_TARGET = {
  DIRECTORY: "directory",
  FOLDER: "folder",
  FILE: "file",
} as const;

export type CustomActionTarget =
  (typeof CUSTOM_ACTION_TARGET)[keyof typeof CUSTOM_ACTION_TARGET];

// Curated Font Awesome keys available to user-defined actions. Font Awesome icons are compile-time
// objects, so persisted config stores one of these stable names rather than arbitrary icon data.
export const CUSTOM_ACTION_ICON = {
  BOLT: "bolt",
  CODE: "code",
  TERMINAL: "terminal",
  APP: "app",
  PLAY: "play",
  GEAR: "gear",
  FILE: "file",
  FOLDER: "folder",
} as const;

export type CustomActionIcon =
  (typeof CUSTOM_ACTION_ICON)[keyof typeof CUSTOM_ACTION_ICON];

// Seed settings used before settings.toml is hydrated and as the reset-to-default baseline in the
// settings dialog. Must match the Rust defaults (functions/settings.rs).
export const DEFAULT_SETTINGS: AppSettings = {
  showHidden: false,
  theme: DEFAULT_THEME,
  accentColor: DEFAULT_ACCENT,
  uiStyle: DEFAULT_UI_STYLE,
  defaultZoom: ZOOM_DEFAULT,
  gridIconSize: DEFAULT_GRID_ICON_SIZE,
  zoomWithModifierWheel: true,
  dateFormat: DEFAULT_DATE_FORMAT,
  sidebarOpacity: DEFAULT_SIDEBAR_OPACITY,
  contextMenuOpacity: DEFAULT_CONTEXT_MENU_OPACITY,
  previewControlsOpacity: DEFAULT_PREVIEW_CONTROLS_OPACITY,
  dialogOpacity: DEFAULT_DIALOG_OPACITY,
  sidebarWidth: DEFAULT_SIDEBAR_WIDTH,
  hideSystemRecents: true,
  showToasts: true,
  startupMode: DEFAULT_STARTUP_MODE,
  homePath: "",
  activateNewTabs: true,
  rememberScrollOnUp: false,
  dragDropAction: DEFAULT_DRAG_DROP_ACTION,
  confirmDragDrop: true,
  confirmDelete: true,
  clickableToasts: true,
  dragToExternalApps: true,
  useCustomFolderPicker: false,
  previewImagesInApp: false,
  previewMarkdownInApp: false,
  openPreviewInWindow: false,
  openPropertiesInWindow: false,
  confirmExportOverwrite: false,
  remoteThumbnails: false,
  showSystemStats: false,
  showFolderSizes: false,
  showVolumeSize: false,
  showToolbarNavigation: true,
  showToolbarHome: true,
  showToolbarViews: true,
  showToolbarInfo: true,
  sizeIgnores: isMacPlatform() ? [...MACOS_SIZE_IGNORES] : [],
  fileTypeExtensions: structuredClone(DEFAULT_FILE_TYPE_EXTENSIONS),
  quickLookThumbnailExtensions: [],
  colorfulFileTypes: false,
  remoteEnabled: false,
  remoteShowHidden: false,
  showOnboarding: true,
  onboardingSeen: false,
  checkForUpdates: true,
  lastSeenVersion: "",
  showChangelogAfterUpdate: true,
};

// DOM KeyboardEvent.key names used in non-configurable key handling (navigation, input
// submit/cancel). These are not user-rebindable bindings — see shared/keymap for those — but
// they still shouldn't be raw string literals scattered through the code.
export const KEY = {
  ENTER: "Enter",
  ESCAPE: "Escape",
  S: "s",
  F: "f",
  BACKSPACE: "Backspace",
  SPACE: " ",
  TAB: "Tab",
  ARROW_UP: "ArrowUp",
  ARROW_DOWN: "ArrowDown",
  ARROW_LEFT: "ArrowLeft",
  ARROW_RIGHT: "ArrowRight",
  HOME: "Home",
  END: "End",
} as const;

// Marker the Rust `read_directory` command returns when a folder is blocked by OS privacy
// protection (e.g. macOS TCC on ~/.Trash). Matched in the UI to prompt for Full Disk Access.
export const ACCESS_DENIED_ERROR = "ACCESS_DENIED";

// Marker the backend returns when a folder would be copied or moved into itself or a descendant.
export const COPY_INTO_SELF_ERROR = "COPY_INTO_SELF";

// Marker the backend returns for a copy or move the user cancelled: not a failure.
export const TRANSFER_CANCELLED_ERROR = "TRANSFER_CANCELLED";

// Where a failed folder listing came from: picks the error notice's title and icon.
export const LOAD_ERROR_SOURCE = {
  LOCAL: "local",
  REMOTE: "remote",
} as const;
export type LoadErrorSource =
  (typeof LOAD_ERROR_SOURCE)[keyof typeof LOAD_ERROR_SOURCE];

// The main application window's Tauri label. Runtime windows get "win-N" labels; the main window
// keeps this fixed label (its tab session restores on launch, it runs the startup cleanup, etc.).
export const MAIN_WINDOW_LABEL = "main";

// The app's on-disk data locations (see AppStorageLocation / functions/storage.rs). Stable ids,
// each mapped to a localized label in the Storage settings panel.
export const STORAGE_KIND = {
  CONFIG: "config",
  CACHE: "cache",
} as const;

export type StorageKind = (typeof STORAGE_KIND)[keyof typeof STORAGE_KIND];

// What a cleanup removes from a registered folder (see CleanupTarget / functions/cleanup.rs).
// CONTENTS empties the folder but keeps it — required for caches whose parent directory must
// survive (e.g. ~/.gradle/caches). FOLDER trashes the registered folder itself, for whole obsolete
// directories. Every cleanup goes to the system Trash, so both modes stay reversible.
export const CLEANUP_MODE = {
  CONTENTS: "contents",
  FOLDER: "folder",
} as const;

export type CleanupMode = (typeof CLEANUP_MODE)[keyof typeof CLEANUP_MODE];

// Stable error codes the cleanup commands return instead of prose, so the message shown to the user
// comes from the translation dictionary. Mirrors the ERROR_* constants in functions/cleanup.rs; any
// other value is a raw backend error and is surfaced as-is.
export const CLEANUP_ERROR = {
  NOT_ABSOLUTE: "CLEANUP_NOT_ABSOLUTE",
  NOT_A_DIR: "CLEANUP_NOT_A_DIR",
  PROTECTED_PATH: "CLEANUP_PROTECTED_PATH",
  DUPLICATE: "CLEANUP_DUPLICATE",
  UNKNOWN_TARGET: "CLEANUP_UNKNOWN_TARGET",
  INVALID_MODE: "CLEANUP_INVALID_MODE",
} as const;

export type CleanupError = (typeof CLEANUP_ERROR)[keyof typeof CLEANUP_ERROR];

// Path scheme marking a remote (SSH/SFTP) location: `sftp://<connId>/absolute/remote/path`. The
// backend routes these to the SFTP backend; every other path is local. Mirrors SFTP_SCHEME in
// src-tauri/src/filesystem/sftp.rs. See SSH_PLAN.md.
export const SFTP_SCHEME = "sftp://";

// Path scheme marking a saved SMB (Windows share) location: `smb://<host>/<share>`. Unlike SFTP,
// these are not browsed through a virtual backend — macOS mounts the share under /Volumes and the
// local filesystem cores browse it there. The scheme is only how the location is stored/identified
// in the sidebar; clicking it resolves (mounting if needed) to the real /Volumes path. Mirrors
// SMB_SCHEME in src-tauri/src/filesystem/smb.rs.
export const SMB_SCHEME = "smb://";

// Prefix the SFTP backend puts on an authentication-failure error (vs network/other), so the UI can
// prompt for a password/passphrase instead of a generic error. Mirrors AUTH_FAILED_MARKER in
// src-tauri/src/filesystem/sftp.rs.
export const SSH_AUTH_FAILED = "SSH_AUTH_FAILED";

// Prefix the SFTP backend puts on a changed-host-key error (possible MITM), so the UI can show a
// clear security warning instead of a generic failure. Mirrors HOST_KEY_CHANGED_MARKER in sftp.rs.
export const SSH_HOST_KEY_CHANGED = "SSH_HOST_KEY_CHANGED";

// Semantic UI colors for elements that support a color variant (e.g. menu items, buttons).
// Values double as CSS modifier class names.
export const UI_COLOR = {
  DEFAULT: "default",
  DANGER: "danger",
} as const;

export type UiColor = (typeof UI_COLOR)[keyof typeof UI_COLOR];
