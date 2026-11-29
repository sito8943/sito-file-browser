# sito-file-browser

Tauri desktop file explorer (local FS, tabs, SFTP/SMB, `sfb` sidecar CLI). Rules live in `AGENTS.md`, `ARCHITECTURE_RULES.md`, `PROJECT_CONTEXT.md` (ownership map).

## Stack

- React 19.2, TypeScript 6, Vite 8, React Router 7, `@sito/ui` 0.12
- Tauri 2, Rust edition 2021 (`src-tauri/`; bins `sito-file-browser`, `sfb`)
- ESLint 10 + Prettier 3; plain CSS with design tokens (no Tailwind); Node 22 (`.nvmrc`)
- npm scripts are canonical; `pnpm-lock.yaml` and `bun.lockb` also exist: do not regenerate lockfiles

## Commands (do NOT run any unless the developer authorizes that exact command)

- Dev: `npm run dev` (vite) / `npm run tauri dev`
- Build: `npm run build 2>&1 | tail -40` (tsc + vite); app: `npm run build:app`; sidecar: `npm run sidecar`
- Lint: `npm run lint 2>&1 | tail -40`; format check: `npm run format:check`
- Rust: `cargo build -q --manifest-path src-tauri/Cargo.toml`, `cargo test -q --manifest-path src-tauri/Cargo.toml [name]`
- No JS test runner configured

## Execution policy (from AGENTS.md)

- Start every task with `git status --short`; ask before touching pre-existing changes; never discard others' work.
- Static inspection only (rg, git diff/log/show, file reads); `git diff --check` allowed. Give the exact command to the developer instead of running builds/tests/lint/dev/installs/cargo/`sfb`.
- Distinguish static inspection from executed verification. Do not commit unless asked. Keep patches narrow.
- Before changes: read `PROJECT_CONTEXT.md` and `ARCHITECTURE_RULES.md`; open only files the ownership map points to. If the owning flow is unknown, say: `No conozco este proyecto lo estudio primero?`
- Source is authoritative; update `PROJECT_CONTEXT.md` only for material architectural changes.

## Structure

- `src/app` composition + routing; `src/features/*` (connections, directory, navigation, remote, settings, sidebar, tabs, volumes, ...)
- `src/shared` cross-feature: components, hooks, managers, models, providers, services, keymap, contextActions
- `src/lang` i18n; `src/styles` tokens/theme (`theme.css`)
- `src-tauri/src` Rust: filesystem, remote, functions, watcher, tray, `bin/` (sfb CLI)
- `src-tauri/{capabilities,*.default.toml}` Tauri permissions, default keymap/context menu
- `plans/` planning docs, `scripts/` tooling, `homebrew/` cask

## Conventions

- Feature-sliced; managers/providers own side effects, components consume state/actions.
- Reuse `@sito/ui`, `@sito/commands`, `@sito/feature-usage`, `@sito/file-icons`; no `link:`.
- Declarative registries, named constants (no magic literals), CSS tokens only (new tokens in `theme.css`), i18n for all user text.
- Frontend/backend contract via Tauri commands (see rules section 13); macOS-first, keep Windows/Linux branches explicit.

## Don't read

- `node_modules`, `.pnpm-store`, `dist`, `src-tauri/target`, `src-tauri/gen`, `Cargo.lock`, lockfiles, `bun.lockb`, `CHANGELOG.md`, `plans/done`
