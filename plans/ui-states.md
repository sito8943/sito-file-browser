# UI states plan — Sito File Browser (Tauri desktop, React + Rust)

Date: 2026-12-17. Summary: the listing flow is already mature (delayed spinner, stall notice, access-denied and remote-error notices, status-bar progress bar). The gaps are in failure reporting for batch operations, the empty-folder state, number/plural formatting and long-name wrapping. Static read only; nothing was run.

Conventions followed: strings in `src/lang/en.ts` (only `en` exists, no es/ca), plain CSS with tokens in `src/styles` (no Tailwind), declarative registries and named constants, `src/shared` for cross-feature pieces. `lib/ui` (`@sito/ui` 0.12) and `@sito/file-icons` 0.1.0 are npm deps here; no `lib/` folder exists in this repo.

## Top gaps (most visible first)

1. Batch copy/move/delete with failures: one error toast per failed file, no "N of M failed" summary, and no success toast at all if any failed (`useFileOperations.ts:129-135, 261-268, 281`).
2. Empty folder shows a blank area: no "This folder is empty" state (only the search no-results line exists, `Directory.tsx:599-605`).
3. No-results state shows the query but has no "Clear search" button (`Directory.tsx:604`).
4. Plurals are hand-rolled ternaries and one bare "1 items"-prone string (`lang/en.ts:989` `items`, `833` "item(s)"); `formatBytes` prints "1 Bytes" and mixes KiB units (`shared/utils/index.ts:15-35`).
5. Spinner has a 150 ms delay but no minimum visible time, and folder load shows a bare spinner replacing the listing (`constants.ts:10`, `Directory.tsx:558-563`).
6. Long file names: ellipsis only, no wrap/clamp for unbroken names in grid/list (`styles/views/Directory.css:432,562,698`; no `overflow-wrap`/`line-clamp` anywhere in `src/styles`).
7. Remote/permission errors are good but have no Retry button or error ID (`RemoteErrorNotice`, `AccessDeniedNotice`).

## Checklist table

| #   | Check                                  | Status             | Evidence                                                                                                                                                                                                                                                   | Fix                                                                                      |
| --- | -------------------------------------- | ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| 1   | Shell stays while loading              | Has                | `Directory.tsx:556-564` (spinner only in the data box; path bar, tabs, sidebar untouched)                                                                                                                                                                  | none                                                                                     |
| 2   | Delayed spinner (~500 ms), min ~200 ms | Partial            | delay 150 ms `useDirectoryContents/constants.ts:10`; no minimum in `useDirectoryContents.ts:313-336`                                                                                                                                                       | WI-5: delay to ~300-500 ms for local, keep fast; add min visible 200 ms                  |
| 3   | Long ops say what and progress         | Has                | `StatusBar.tsx:92-105` label + bar, indeterminate when total=0; byte progress `useFileOperations.ts:246-250`                                                                                                                                               | Partial: progress is per item bytes, not "3 of 12 files"; add count to label (WI-2)      |
| 4   | Content-shaped skeletons               | Missing            | only `ImagePreviewSkeleton`; folder load uses `Spinner`                                                                                                                                                                                                    | WI-5: row skeletons matching list columns (L) or keep spinner (low value for fast local) |
| 5   | Optimistic cheap toggles               | N/A / not verified | file ops are real FS calls; tags/pins not checked                                                                                                                                                                                                          | skip                                                                                     |
| 6   | Refetch keeps old data                 | Has                | background refresh never sets `loadingDir` (`useDirectoryContents.ts:51-54, 100-140`); old listing stays until new lands                                                                                                                                   | none                                                                                     |
| 7a  | Empty first-use                        | Missing            | no empty-folder string in `lang/en.ts`; `EntriesView` has no empty branch                                                                                                                                                                                  | WI-1                                                                                     |
| 7b  | No results: query + clear              | Partial            | query shown `Directory.tsx:604`, no clear button                                                                                                                                                                                                           | WI-1                                                                                     |
| 7c  | All done                               | N/A                |                                                                                                                                                                                                                                                            |                                                                                          |
| 8   | null vs []                             | Partial            | `dirContent` starts `[]` (`useDirectoryContents.ts:46`), `volumes` starts `[]`; `loadDirectory` returns `files: []` on error (line 108). Mitigated by `contentPath`, `loadError`, `accessDenied`. Non-SFTP read errors (not denied) give silent empty list | WI-3: surface generic read error for local paths too                                     |
| 9   | Errors: plain words, Retry, error ID   | Partial            | `RemoteErrorNotice`, `AccessDeniedNotice` explain; no Retry/ID (not verified for RemoteErrorNotice button)                                                                                                                                                 | WI-3                                                                                     |
| 10  | Partial failures isolated              | Partial            | per-file toasts only; no persistent marker; copy/move success toast suppressed when any failed                                                                                                                                                             | WI-2                                                                                     |
| 11  | Submit buttons spinner/stable/no dup   | Not verified       | dialogs (ConnectionDialog, SmbDialog) not read                                                                                                                                                                                                             | audit in follow-up                                                                       |
| 12  | Failed save keeps values               | Not verified       |                                                                                                                                                                                                                                                            | audit in follow-up                                                                       |
| 13  | Validate on blur                       | Not verified       |                                                                                                                                                                                                                                                            | audit in follow-up                                                                       |
| 14  | Errors not color only                  | Partial            | notices have icons (`AccessDeniedNotice` lock); toast types not verified; Spinner has no aria (`Spinner.tsx`)                                                                                                                                              | WI-6: `role="status"` + aria-label on Spinner, `role="alert"` on error notices           |
| 15  | Imperfect data fallbacks               | Partial            | `formatBytes` handles 0/NaN as "0 Bytes" (`utils/index.ts:16`) but folder sizes unknown vs 0 look the same; icons fall back via `@sito/file-icons` (not verified)                                                                                          | WI-4                                                                                     |
| 16  | Big numbers                            | Has                | `formatBytes` binary units, 2 decimals                                                                                                                                                                                                                     | WI-4 label fixes                                                                         |
| 17  | Overflow wrap + clamp                  | Partial            | ellipsis + `min-width:0` present (`Directory.css:432,562,698,714,750,846`, `StatusBar.css:68-70`); no wrap/clamp; grid-name behaviour not verified; toast long names not verified                                                                          | WI-6                                                                                     |
| 18  | Plurals                                | Partial            | ternaries `lang/en.ts:171,990,991,656`; `items: n => "${n} items"` (989) wrong for 1; "item(s)" (833); es/ca absent                                                                                                                                        | WI-4                                                                                     |

## Work items (small PRs)

### WI-1 Empty folder and no-results states (S-M)

- Files: `features/directory/Directory.tsx` (~599-605), new `components/EmptyState/` (or reuse `AccessDeniedNotice` layout/CSS), `lang/en.ts`, `styles/views/Directory.css` (near `.no_results` line 228).
- Add: empty folder (not search, not loading, no error, `sorted.length===0`, `contentCurrent`): headline "This folder is empty", one line "Drop files here or paste to add them", single button "New folder" (existing create-folder action). Special cases: Trash ("Trash is empty"), Recents, tag view, remote.
- No results: keep `noResults(query)` and add a "Clear search" button wired to the existing search reset.
- Acceptance: empty local folder shows the state (never during load or on error); search with no match shows query and a button that restores the listing; context menu on the empty floor still works.
- Test: no JS runner; manual: empty folder, Trash, search "zzz", unreadable folder (must show error, not empty).

### WI-2 Batch failure summary and progress count (M)

**Status: done** in 0.26.0 (`762815a`, `features/directory/hooks/useBatchFailures`).

- Files: `useFileOperations.ts` (delete 120-160, paste 252-290, transferTo 311-360, restore 196-230), `lang/en.ts`, `StatusBar.tsx`.
- Collect failures in an array instead of toasting each; after the loop: one toast "Copied 8 of 10 items. 2 failed" with a "Details" action listing name + reason (reuse toast action pattern `revealAction`). Persist the warning (e.g. status-bar badge "2 failed" until dismissed) so it is not only a toast. Still record undo for the successful transfers (already done). Show success toast for the successful subset.
- Progress label: "Copying 3 of 10" in addition to the byte bar; cancel button if backend supports it (not verified in `fs.copy`).
- Acceptance: with 1 of N failing, exactly one summary toast; the rest of the files still complete; counts correct; no toast storm on 100 failures.
- Test: extract failure aggregation into `utils.ts` pure function and unit test it (a runner would need adding: ask first), or manual with read-only source files.

### WI-3 Listing read errors and permissions (M)

**Status: done** on branch `0.27.0` (to ship in 0.27.0). Every non-denied failure (local or SFTP) becomes a `DirectoryLoadError` (`useDirectoryContents/utils.ts`); `RemoteErrorNotice` renamed to `LoadErrorNotice` (title/icon per source, Retry, copyable error code from the 2nd failed load). Access denied is unchanged: it already leaves the folder and prompts for Full Disk Access.

- Files: `useDirectoryContents.ts:90-115` (`loadDirectory`), `RemoteErrorNotice`, `AccessDeniedNotice`, `lang/en.ts`.
- Local read failures other than access denied (ENOENT, EIO, name too long) currently return `[]` and look empty. Return `error` for all paths, show the notice with plain text ("Couldn't open this folder: ..."), Retry button (calls `refreshDir`), and an error code/ID with copy button after a second failure.
- Acceptance: unreadable or vanished local folder shows an error notice with Retry, not the empty state from WI-1.
- Test: manual with chmod 000 folder (permission), deleted folder, unmounted volume.

### WI-4 Number and plural formatting (S)

- Files: `shared/utils/index.ts` (`formatBytes`), `lang/en.ts` (171, 656, 833, 989-991), `lang/index.ts`.
- Plural helper in `src/lang` (`Intl.PluralRules` driven `plural(n, {one, other})`) and use it everywhere; remove `items` or make it plural-aware; "item(s)" -> proper plural; `formatBytes(1)` -> "1 byte", use "B". Unknown size vs 0: show "—" for unknown (never "0 Bytes" when data is undefined/NaN).
- Acceptance: "1 item", "0 items", "2 items selected", "1 byte"; no NaN/undefined in size column, properties, status bar.
- Test: table-driven unit test for `formatBytes` and the plural helper (needs a runner; propose Vitest, ask first).

### WI-5 Loading polish (S-M)

- Files: `useDirectoryContents.ts:313-356`, `constants.ts`, `Directory.tsx:558`, `styles/views/Directory.css:851`.
- Keep delayed spinner; add minimum visible time (~200 ms) by delaying `setLoadingDir(false)` if the spinner showed less than that. Raise delay for local paths to ~300-500 ms, keep short for remote if desired (tune with constants). For slow remote/huge folders, show text ("Reading folder…" + path) next to the spinner; optional row skeleton matching list columns.
- Acceptance: fast local listing never shows spinner; slow one shows it at least 200 ms; no layout jump.
- Test: manual with slow SMB/SFTP, or throttle via a debug delay constant.

### WI-6 Overflow and a11y (S)

- Files: `styles/views/Directory.css` (432, 562, 698, 714, 750, 846), `Toast.css`, `Spinner.tsx`, notices.
- Grid names: `overflow-wrap: anywhere` + 2-line clamp (`-webkit-line-clamp: 2`), keep list names single-line ellipsis with full name tooltip (check existing tooltip). Toasts and Properties: `overflow-wrap:anywhere` for long paths (`Properties.css:52` uses `word-break: break-word`, check). Spinner: `role="status"` + localized `aria-label`; notices: `role="alert"`.
- Acceptance: 200-char name with no spaces and a long path in toasts stay inside their boxes in grid, list, column view, rename input.
- Test: manual with generated long-name files.

## Shared libs

- `@sito/ui` (`lib/ui`, workspace repo, not in this repo): propose once an `EmptyState` (first use / no results with clear / done), a `useDelayedFlag(delay, minVisible)` hook (WI-5 logic would move there), and an `ErrorNotice` with Retry + error ID copy. Not verified whether `@sito/ui` 0.12 already ships these; check before building locally. This app uses its own `Spinner`/`Button`/`Icon` wrappers in `src/shared/components/elements`.
- `@sito/file-icons` (`lib/sito-file-icons`): fallback icon for unknown extensions not verified here; if "undefined"/missing icon appears for odd names, fix in the lib (dist is versioned).
- Plural helper and `formatBytes` could live in `sito-app-core` if other apps need them; keep local for now.

## Suggested order

WI-2, WI-1, WI-3, WI-4, WI-6, WI-5. Each is a separate PR; WI-1 depends on WI-3 only for the error-vs-empty distinction (ship WI-3 first if both).
