import type {
  Menu,
  PredefinedMenuItemOptions,
  Submenu,
} from "@tauri-apps/api/menu";

import type { KeymapAction } from "@/shared/keymap";

import type { MENU_BAR_ENTRY, MENU_BAR_ROLE } from "./constants";

// A native item macOS implements itself (Copy, Hide, Quit, Separator…).
export type SystemMenuItem = PredefinedMenuItemOptions["item"];

// One row of a menu-bar menu: one of our keymap actions, or a native item.
export type MenuBarEntry =
  | {
      kind: typeof MENU_BAR_ENTRY.ACTION;
      action: KeymapAction;
      label: () => string;
    }
  | { kind: typeof MENU_BAR_ENTRY.SYSTEM; item: SystemMenuItem };

export type MenuBarRole = (typeof MENU_BAR_ROLE)[keyof typeof MENU_BAR_ROLE];

export type MenuBarSection = {
  title: () => string;
  entries: readonly MenuBarEntry[];
  role?: MenuBarRole;
};

// A built menu bar: the menu plus the submenus macOS should treat as its Window / Help menus.
export type BuiltMenuBar = {
  menu: Menu;
  roles: ReadonlyArray<{ role: MenuBarRole; submenu: Submenu }>;
};
