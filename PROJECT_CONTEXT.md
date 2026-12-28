# Sito File Browser - Project Context

Last reviewed: 2026-08-09

This is the navigation map for agents working in this repository. It exists to avoid a full-repo
study at the start of every task. Read this file, then inspect only the owning files named for the
requested flow. Source code remains authoritative when details drift.

## Product

Sito File Browser is a Tauri desktop file explorer with:

- local filesystem browsing and operations;
- tabs with per-tab navigation history, search, scroll position, and panel state;
- grid/list/column views, previews, Properties, Finder tags, context menus, and keyboard navigation;
- removable-volume handling and macOS Full Disk Access recovery;
- SFTP browsing and native macOS SMB mounts;
- persistent settings, sidebar groups, folder view preferences, and keybindings;
- an `sfb` sidecar CLI that shares Rust filesystem cores with the GUI;
- a local control socket used by `sfb ui-*` and optional automation.

The product version comes from `package.json`. At this review it is `0.8.0`.

## Technology

- Frontend: React 19, TypeScript 6, Vite 8.
- Desktop/backend: Tauri 2 and Rust 2021.
- Router: React Router 6.
- UI base: `@sito/ui`, wrapped by repository-local elements and patterns where Tauri-specific
  behavior is needed.
- Icons: Font Awesome through the local `Icon` abstraction.
- Styling: plain CSS with global design tokens; no Tailwind.
- Repository documentation and `package.json` scripts use npm commands. The tree also contains
  `pnpm-lock.yaml` and `bun.lockb`, so do not change package-manager conventions or regenerate
  lockfiles without explicit developer direction.
- Expected Node version: Node 22 via `.nvmrc`.
- macOS has the richest integration; Windows/Linux branches must remain explicit and safe.

Do not infer readiness from these versions. Validation is static unless the developer explicitly
authorizes execution.

## Required architecture contract

`ARCHITECTURE_RULES.md` is mandatory before code changes. Its central rules are:

- feature-sliced frontend under `src/features`;
- genuinely cross-feature code under `src/shared`;
- app composition and routing under `src/app`;
- managers/providers own orchestration and domain side effects;
- presentational components consume state/actions instead of calling services directly;
- one non-trivial hook/component per file with sibling `types.ts`, `constants.ts`, or `utils.ts`;
- centralized route constants, typed models, i18n, and semantic constants;
- component CSS mirrors the component tree and uses tokens from `src/styles/theme.css`.
- interface style (`uiStyle`: Sito or native macOS) is token-driven: `useUiStyle` sets
  `data-style="mac"` and `theme.css` re-points tokens; `useNativeChrome` + `set_native_chrome`
  (window.rs) switch the overlay title bar and sidebar vibrancy; `SystemIconsProvider` +
  `get_system_icon` (functions/system_icons.rs) swap Font Awesome for SF Symbols (`Icon`, via
  `SF_SYMBOLS`) and Finder icons (`EntryIcon`), falling back to Font Awesome.
  Native style also follows the macOS sidebar size (`useSidebarSize` + `get_sidebar_size` →
  `data-sidebar-size`) and stripes list rows (`--color-entry-row-alternate`). In both styles,
  `useReduceTransparency` + `get_reduce_transparency` set `data-reduce-transparency` (solid
  surfaces, no blur).
- Windows 11 File Explorer style (`uiStyle` "windows" on any platform; "native" on Windows):
  `resolveUiStyle` (shared/utils/platform.ts) maps the setting to `data-style="windows"`; theme.css
  holds the Fluent tokens, index.css turns `.App` into Explorer's grid (tab / address / command
  rows spanning the window via `display: contents` on AppContent, nav pane | files below). Only on
  Windows (`hasNativeChrome`): `set_native_chrome` drops decorations and applies Mica Alt
  (`data-native-chrome="windows"`), `features/titleBar` draws the caption buttons, `Icon` draws
  Segoe Fluent Icons glyphs (`FLUENT_GLYPHS`, `FluentGlyph`) and `get_system_icon` returns shell
  icons from the system image list. Off Windows the look is CSS-only with Font Awesome.
- macOS menu bar: `features/menuBar` builds it from `MENU_BAR_SECTIONS` with the Tauri JS menu API;
  our items have no accelerators and replay the action's live shortcut as a synthetic keydown, so
  the hotkey resolver (scopes, modals, rebinding) decides what runs. Counted as `menu_bar.*`.

## Runtime composition

The normal window starts at `src/app/main.tsx`:

```text
src/app/main.tsx
  BrowserRouter
    ConnectionsProvider
      App
        StateProvider
          Modal/Tags/Keymap/Hotkey/Confirm/... providers
            SettingsProvider
              SideBar
              AppContent
```

`src/app/main.tsx` also detects detached `preview` and `properties` panel query parameters and
renders the corresponding minimal window instead of the full browser.

`src/app/App.tsx` is the composition root. It creates `FileSystemManager`, loads app settings,
owns `useTabs` and `useDirectoryContents`, wires global providers, mirrors UI state to Rust, and
reveals the initially hidden Tauri window after settings and first content are ready.

`src/app/AppContent.tsx` owns the visible shell:

- `TabBar`;
- `PathBar`;
- `QuickBar` for directory routes;
- `/` -> `Volumes`;
- `/directory` -> `Directory`;
- `InfoPanel` for directory routes.

Routes are defined only in `src/app/routes.ts`.

## Navigation and directory-loading flow

The core path is:

```text
user navigation
  -> useTabs.setPath / goBack / goForward
  -> active tab path changes
  -> useDirectoryContents
  -> FileSystemManager.readDirectory
  -> src/shared/services/api.ts
  -> Tauri read_directory
  -> src-tauri/src/filesystem/fs.rs
  -> directory entries return to React state
  -> DirectoryProvider derives visible entries and feature state
  -> Directory / EntriesView renders them
```

Owners:

- Tab state/history/session persistence: `src/features/tabs/hooks/useTabs/useTabs.ts` and
  `src/features/tabs/utils.ts`.
- Directory load, access-denied handling, loading/stalled state, focus refresh, and watchers:
  `src/app/hooks/useDirectoryContents/useDirectoryContents.ts`.
- Cross-feature filesystem API: `src/shared/managers/FileSystemManager.ts`.
- Tauri invoke/listen/channel wrappers: `src/shared/services/api.ts`.
- Directory domain state: `src/features/directory/providers/DirectoryProvider`.
- Directory surface and interaction wiring: `src/features/directory/Directory.tsx`.
- Visible entries, batching, lazy rendering, and tag loading:
  `src/features/directory/components/EntriesView`.
- Local directory metadata/listing: `src-tauri/src/filesystem/fs.rs`.

Important contracts:

- `""` represents the Volumes route, not a filesystem path.
- Recents and Finder-tag paths are virtual listings and must not be passed through normal local
  directory watchers or size indexing.
- `sftp://` paths route to the SFTP backend.
- A navigation load is guarded so a stale result cannot overwrite a newer path.
- Slow navigation shows the app loader; a long stalled mount shows an escape notice.
- `ACCESS_DENIED` is a navigation failure. `App.tsx` leaves through tab history or Volumes instead
  of stranding the tab on the protected path.
- Local directory listing and other blocking filesystem work belong on a blocking worker, never on
  Tauri's main thread.

## Watchers and directory sizes

There are two distinct watcher purposes:

- `api.watchDirectory` uses `@tauri-apps/plugin-fs` non-recursively to refresh the visible listing
  when direct children change.
- `watchDirSizes` calls `src-tauri/src/watcher.rs`, which watches recursively and keeps the SQLite
  directory-size index accurate for Properties and the optional Size column.

Directory-size ownership:

- UI calculation/state: `src/features/directory/hooks/useDirSizes.ts`.
- Frontend in-memory cache: `src/features/directory/hooks/dirSizeCache.ts`.
- Persistent SQLite cache and recursive indexing: `src-tauri/src/index.rs`.
- Live recursive updates: `src-tauri/src/watcher.rs`.
- Ignore rules: `src-tauri/src/ignore.rs` plus the mirrored Settings contract.

Recursive walks and native watcher registration can be expensive. They must be asynchronous from
the UI's perspective. Frontend cancellation does not automatically cancel Rust work that has
already started.

## Directory feature ownership

`src/features/directory` owns:

- list/grid/column entries (column view: `components/ColumnBrowser` + `hooks/useColumnView`), selection, marquee selection, keyboard/typeahead navigation;
- copy, cut, paste, move, rename, trash, permanent delete, new folder, archive operations;
- context menus and quick actions;
- previews for image, audio, video, PDF, and Markdown;
- Properties and InfoPanel;
- folder sizes, thumbnails, tags, drag/drop, writability, search, sort, columns, and zoom.

Start with `DirectoryProvider` for shared directory state and `Directory.tsx` for surface
orchestration. Leaf components should not create new global state or call Tauri directly.

Current-folder Properties cannot be derived from `dirContent`, because that contains the folder's
children. It uses the backend `get_entry` path and reuses the existing Properties flow.

Typeahead feedback reuses `useKeyboardNav`; do not add a second keyboard listener. Its buffer/timer
and prefix matching live in `src/shared/hooks/useTypeahead` (also used by the path picker).

## Frontend feature map

- `src/features/connections`: SFTP connection state and SMB orchestration. The durable SMB owner is
  `ConnectionsProvider`, supported by `ConnectionsManager` and `SmbManager`.
- `src/features/directory`: directory domain and views.
- `src/features/navigation`: path bar, crumbs, and path search.
- `src/features/quickbar`: directory quick actions.
- `src/features/remote`: 0.18.0 remote control UI state (`RemoteProvider`/`RemoteManager`), the
  QR + SAS pairing dialog and the active-session indicator. Its Settings rows ("Phone access" in
  the Remote section) live in the settings controls and use `useRemote()`.
- `src/features/settings`: schema-driven Settings UI, provider, and manager.
- `src/features/shortcuts`: shortcut-help UI/catalog integration.
- `src/features/sidebar`: sidebar groups, pinned folders, volumes, locations, connections, resize,
  editing, and sidebar context actions.
- `src/features/tabs`: tabs, history, tab shortcuts, and persisted per-window sessions.
- `src/features/volumes`: volume view/cards and volume actions.

Cross-feature infrastructure belongs in `src/shared`, notably:

- `shared/components/elements`: small domain-agnostic primitives;
- `shared/components/patterns`: reusable compositions such as dialogs, popups, menus, and toasts;
- `shared/keymap`: app keymap/scopes backed by the shared `@sito/commands` hotkey dispatcher;
- `shared/formats`: the settings-backed file-type extension store and entry icon colours
  (`entryIconColor`), shared by the directory, Settings, and the path picker; categories,
  normalisation, glyphs (`getFileIcon`) and category colours come from `@sito/file-icons`
  (linked from `../../lib/sito-file-icons`);
- `shared/managers/FileSystemManager.ts`: filesystem domain boundary;
- `shared/providers`: modal, confirm, picker, tags, archive, and app-state providers;
- `shared/services/api.ts`: the frontend/Tauri boundary;
- `shared/usage`: opt-in anonymous usage counts (`@sito/feature-usage`, fetch transport): consent
  notice + `UsageProvider` (main windows only), counted at the action menus/quick bar, the
  `useHotkey(s)` wrappers, `SettingsProvider.update`, route changes, and the named `USAGE_EVENT`
  features (grouped per area in `shared/usage/constants.ts`) at each feature's choke point; the
  catalogue is built from those registries (plus sidebar/volume menus and settings sections) in
  `src/app/usage`. `ConnectionsProvider` sits above `UsageProvider`, so connection features count
  in `SideBar.tsx`;
- `shared/models`, `shared/search`, `shared/utils`, and `shared/constants.ts`.

Context-menu layout and user-defined process actions are persisted separately from app settings in
`context_menu.toml`. The editor lives under the Settings custom controls and routes through
`SettingsManager`; loading/rendering remains owned by the directory action registry and
`useContextMenuLayout`, while `src-tauri/src/functions/context_menu.rs` validates, saves, broadcasts,
and executes configured actions. Custom commands run directly with an argv list (never through a
shell) and support path placeholders; virtual/remote/Trash entries do not expose them.

## Settings contract

Settings are persisted by Rust in `settings.toml`. A settings change normally crosses all of:

1. `AppSettings` in `src/shared/services/api.ts`;
2. frontend defaults/constants where applicable;
3. `src/features/settings/schema`;
4. `src/features/settings/providers/SettingsProvider`;
5. `src-tauri/src/functions/settings.rs`;
6. `src/lang/en.ts`;
7. the consuming hook/component.

Do not change only the visible control or only the Rust default.

Per-folder columns, view, sort, and zoom (one value per view: grid and list are independent;
column view reuses the list zoom) are
stored separately through `src-tauri/src/functions/folder_columns.rs`.

The Storage section also hosts the cleanup watch list, which is **not** part of that contract: the
folders the user registered to watch and reclaim live in `cleanup.toml` through
`src-tauri/src/functions/cleanup.rs`, reached from the UI via `SettingsManager`. Adding or cleaning a
folder is not a settings write, so it skips the seven-step alignment above. Cleanups always move
items to the system Trash (never a permanent delete), and `cleanup.rs` re-validates the target
immediately before deleting — refusing OS-owned trees, volume roots, the home dir, and any ancestor
of the app config dir.

Editable keybindings route through `src/shared/keymap`, Settings schema, and
`src-tauri/src/functions/keymap.rs`; preserve platform overrides when writing one binding.

The file-type editor reports image thumbnail capabilities through `FileSystemManager` and
`get_thumbnail_capabilities`. For unsupported image extensions, macOS users can test a local sample
with `probe_quicklook_thumbnail`, inspect the result, and enable `quickLookThumbnailExtensions` in
settings. `get_thumbnail` reads that list on its worker and uses the existing Quick Look generator;
its cache key includes the selected method. Failed samples never change settings or disable a
format. This enables thumbnails only, not WebView full-size preview support. Windows/Linux do not
offer this alternative. Reopen the folder after settings are saved to retry existing thumbnails.

Image preview separately calls `prepare_image_preview` through `FileSystemManager` to authorize
the selected local file in the asset scope, including hidden paths. `useImageLoad` bounds direct
WebView decoding; on failure or timeout, macOS retries once with a cached Quick Look render sized
from the source's `sips` dimensions (clamped to 2048-4096 px; PNG when translucent, otherwise
JPEG). This is a compatible representation, not always the full-resolution original. Renders live
in `thumbnails/preview/` with their own LRU budget, separate from grid thumbnails; navigation aborts
consumption of stale results. Other platforms report an error if direct decoding fails. Original
files are never rewritten.

## Remote and platform paths

SFTP:

- frontend/API path scheme: `sftp://<connection>/<path>`;
- feature state: `src/features/connections`;
- backend: `src-tauri/src/filesystem/sftp.rs`;
- saved non-secret fields: `connections.toml`;
- macOS secrets: OS Keychain;
- remote files are materialized into a local cache before OS open/preview where required.

SMB:

- saved logical path: `smb://host/share#label`;
- orchestration owner: `ConnectionsProvider` and `SmbManager`;
- backend diagnostics/mount lookup: `src-tauri/src/filesystem/smb.rs`;
- macOS performs native authentication/mounting and exposes the share under `/Volumes`;
- do not duplicate SMB connection state in `SideBar.tsx`.

macOS-specific behavior includes Finder tags/xattrs, Full Disk Access, Dock menu, Trash semantics,
native SMB, Keychain secrets, terminal opening, preview generation, folder-handler integration, and
the Finder Sync contextual action. The Finder extension currently monitors the user's home folder
and its descendants; users enable it under System Settings → General → Login Items & Extensions →
Extensions → Finder. Its build target is `src-tauri/macos/FinderSync.xcodeproj`, bundled by
`scripts/build-finder-sync.mjs`; external volumes and paths outside the home folder are not covered.
Use explicit `cfg`/platform branches and return errors instead of panicking.

## Rust map

- `src-tauri/src/main.rs`: Tauri builder, managed state, plugins, command registration, window
  lifecycle, opened URLs, and startup background work.
- `src-tauri/src/lib.rs`: shared library exports for the GUI and CLI.
- `src-tauri/src/bin/sfb.rs`: headless JSON CLI and UI-control commands.
- `src-tauri/src/filesystem/fs.rs`: local listing, metadata, search, thumbnails, open/copy/move/
  rename/create/delete/restore operations.
- `src-tauri/src/filesystem/copy.rs`: local copy engine behind copy/move (staged copy, links kept;
  `copy/macos.rs` uses copyfile(3), `copy/portable.rs` covers the other platforms).
- `src-tauri/src/filesystem/transfers.rs`: cancel flags of running copies/moves (`cancel_transfer`); the
  UI side is `useTransferBatch`, shared by paste and drag-and-drop.
- `src-tauri/src/filesystem/archive.rs`: archive compression/extraction.
- `src-tauri/src/filesystem/sftp.rs`: SSH/SFTP connections, remote operations, keychain, cache.
  Transfers are staged, cancellable and keep links (`sftp/links.rs`); `sftp/tree_tests.rs` runs them
  against the machine's own OpenSSH `sftp-server`.
- `src-tauri/src/filesystem/conflict.rs`: what a copy or move does when the name is taken (keep both,
  replace, fail). Replacing uses the Trash (`trash.rs`); on a server it deletes (`sftp/conflict.rs`).
  The UI asks first through `ConflictProvider` in `src/features/directory`.
- `src-tauri/src/filesystem/smb.rs`: SMB diagnostics and native mounts.
- `src-tauri/src/filesystem/tags.rs`: Finder tags.
- `src-tauri/src/filesystem/volumes.rs`: mounted volumes and host information.
- `src-tauri/src/index.rs`: persistent recursive directory-size index. What a folder size leaves out
  (other disks, cloud-only folders) is in `src-tauri/src/filesystem/size_limits.rs`.
- `src-tauri/src/watcher.rs`: live recursive size-index watcher.
- `src-tauri/src/functions`: settings, sidebar, keymap, context menu, terminal, control socket,
  storage, cleanup watch list, clipboard, system integration, and folder preferences.
- `src-tauri/src/window.rs`: normal and detached Tauri windows.
- `src-tauri/src/remote/`: 0.18.0 remote control (in progress). `service.rs` lifecycle (gated by
  `remoteEnabled` + sito-auth sign-in), `commands.rs` adapters, `relay_client.rs` WSS, `auth.rs`,
  `crypto.rs`/`wire.rs`/`session.rs`/`pairing.rs` E2E protocol, `handlers.rs` read-only allowlist
  over the fs cores, `paths.rs` root confinement, `store.rs` (`remote.toml`). Design and security
  rules: `plans/REMOTE_CONTROL_PLAN.md`.

The GUI and `sfb` CLI intentionally reuse plain Rust core functions. Put reusable filesystem
behavior in the core, then keep the Tauri command and CLI as adapters.

## UI, CSS, and translations

- Import shared theme/global CSS from `src/app/main.tsx`.
- Reuse `@sito/ui` through repository-local wrappers when local Tauri behavior is required.
- `Icon` is the centralized Font Awesome renderer.
- Place component CSS under `src/styles/components` and view CSS under `src/styles/views`.
- Use variables from `src/styles/theme.css`; do not introduce raw design literals when a token
  exists.
- The active translation dictionary is `src/lang/en.ts`, exported through `src/lang/index.ts`.
- User-facing strings belong in the translation dictionary, not inline or in constants.

## CLI and control channel

`sfb` is a sidecar binary sharing the Rust filesystem cores. Its canonical grammar is
`sfb <verb> <resource> [target ...] [--options]`; the older flat command names remain aliases that
resolve to the same declarative registry entries. `api-resources`, `explain`, `schema`, and `help`
are generated from that registry. Its public behavior and installation notes are documented in
`README.md`.

The GUI exposes a Unix socket in the app config directory:

- normal automation commands can inspect state or navigate/open windows;
- deeper `ui-probe` introspection is debug-only;
- release/debug security boundaries are documented in `README.md` and implemented in
  `src-tauri/src/functions/control.rs`.

Do not execute `sfb` from an agent session unless the developer explicitly authorizes it.

## Task routing table

| Request                                              | Start here                                                                                         |
| ---------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| Navigation, Back/Forward, tabs, scroll restoration   | `src/features/tabs/hooks/useTabs`, `src/features/tabs/utils.ts`                                    |
| Folder load, spinner, stalls, access denied, refresh | `src/app/hooks/useDirectoryContents`                                                               |
| Entry list/render/selection                          | `src/features/directory/Directory.tsx`, `DirectoryProvider`, `EntriesView`                         |
| File operations                                      | directory actions/hooks -> `FileSystemManager` -> `api.ts` -> Rust filesystem core                 |
| Context-menu layout/custom process actions           | directory action registry, Settings custom-action editor, `functions/context_menu.rs`              |
| Preview or Properties                                | `src/features/directory/components/Preview` or `Properties` and their hooks                        |
| Folder sizes/watchers                                | `useDirSizes.ts`, `src-tauri/src/index.rs`, `src-tauri/src/watcher.rs`                             |
| Thumbnails                                           | `DirEntry` thumbnail hooks and `src-tauri/src/filesystem/fs.rs`                                    |
| Settings                                             | Settings schema/provider, `api.ts`, `src-tauri/src/functions/settings.rs`, translations            |
| Disk usage / cleanup watch list                      | `controls/StorageBelow`, `controls/CleanupBelow`, `functions/storage.rs`, `cleanup.rs`             |
| Keyboard shortcuts                                   | `src/shared/keymap`, `src/features/shortcuts`, keymap Settings schema                              |
| Sidebar                                              | `src/features/sidebar`; network orchestration remains in `ConnectionsProvider`                     |
| SFTP                                                 | `src/features/connections`, `api.ts`, `src-tauri/src/filesystem/sftp.rs`, `plans/done/SSH_PLAN.md` |
| SMB                                                  | `ConnectionsProvider`, `SmbManager`, `src-tauri/src/filesystem/smb.rs`                             |
| Volumes/eject/NTFS                                   | `src/features/volumes`, directory writability hook, Rust volumes/system functions                  |
| Tauri windows, Dock, opened URLs                     | `src-tauri/src/main.rs`, `window.rs`, `dock_menu.rs`                                               |
| Shared UI primitive                                  | local `shared/components` wrapper first, then inspect `@sito/ui` contract                          |

## Documentation routing

- `README.md`: setup, run/build instructions for the developer, CLI, control channel, macOS access.
- `ARCHITECTURE_RULES.md`: mandatory code organization and CSS contract.
- `Features.md`: high-level product checklist; it may lag implementation.
- `plans/done/SSH_PLAN.md`: SFTP architecture (done) and known gaps.
- `plans/done/SIZE_INDEX_PORT_PLAN.md`: size-index port (done).
- `plans/SPLIT_SCREEN_PLAN.md`: split-screen proposal.
- `plans/REMOTE_CONTROL_PLAN.md`: 0.18.0 remote control (Android app + VPS relay + sito-auth).
- `plans/done`: historical migrations and completed plans; do not read them unless the request is
  specifically about that history.
- `CHANGELOG.md`: released behavior/history.

## Static-only verification boundary

Agents must not run the repository scripts or project executables without explicit permission.
Allowed static checks do not prove runtime behavior:

- `git status --short`;
- `git diff`, `git diff --stat`, `git diff --check`;
- `rg` and direct source/config reads;
- `git log`, `git show`, and `git blame` when history is relevant.

When handing work back, state that build, lint, tests, and runtime reproduction were not run.
