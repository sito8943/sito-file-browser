import {
  Menu,
  MenuItem,
  PredefinedMenuItem,
  Submenu,
} from "@tauri-apps/api/menu";

import type { BindingOrList, KeymapAction } from "@/shared/keymap";

import { DIGIT_KEY, MENU_BAR_ENTRY, MENU_BAR_ROLE } from "./constants";
import type {
  BuiltMenuBar,
  MenuBarEntry,
  MenuBarSection,
  SystemMenuItem,
} from "./types";

export const actionEntry = (
  action: KeymapAction,
  label: () => string,
): MenuBarEntry => ({ kind: MENU_BAR_ENTRY.ACTION, action, label });

export const systemEntry = (item: SystemMenuItem): MenuBarEntry => ({
  kind: MENU_BAR_ENTRY.SYSTEM,
  item,
});

// The keydown an action's (first) shortcut would produce, so a menu click goes through the same
// hotkey resolver as the keyboard: scopes, open dialogs and the user's rebinding all apply. Null
// when the action has no shortcut. `mod` is ⌘ on macOS and Ctrl elsewhere.
export const keyboardEventFor = (
  bindingOrList: BindingOrList | undefined,
  isMac: boolean,
): KeyboardEvent | null => {
  const binding = Array.isArray(bindingOrList)
    ? bindingOrList[0]
    : bindingOrList;
  const key = binding?.keys[0];
  if (!binding || !key) return null;
  const mod = !!binding.mod;
  return new KeyboardEvent("keydown", {
    key,
    code: DIGIT_KEY.test(key) ? `Digit${key}` : "",
    metaKey: mod && isMac,
    ctrlKey: !!binding.ctrl || (mod && !isMac),
    shiftKey: !!binding.shift,
    altKey: !!binding.alt,
    bubbles: true,
    cancelable: true,
  });
};

const buildEntry = (
  entry: MenuBarEntry,
  run: (action: KeymapAction) => void,
): Promise<MenuItem | PredefinedMenuItem> =>
  entry.kind === MENU_BAR_ENTRY.ACTION
    ? MenuItem.new({ text: entry.label(), action: () => run(entry.action) })
    : PredefinedMenuItem.new({ item: entry.item });

// Builds the whole menu bar from the declarative sections. Our items carry no accelerator: the
// webview already handles every shortcut, and a native key equivalent could fire an action while
// the user is typing in a text field.
export const buildMenuBar = async (
  sections: readonly MenuBarSection[],
  run: (action: KeymapAction) => void,
): Promise<BuiltMenuBar> => {
  const submenus = await Promise.all(
    sections.map(async (section) =>
      Submenu.new({
        text: section.title(),
        items: await Promise.all(
          section.entries.map((entry) => buildEntry(entry, run)),
        ),
      }),
    ),
  );
  const roles = sections.flatMap((section, index) =>
    section.role ? [{ role: section.role, submenu: submenus[index] }] : [],
  );
  return { menu: await Menu.new({ items: submenus }), roles };
};

// Makes `bar` the app's menu bar and hands macOS its Window and Help menus. Called again whenever
// another browser window comes to the front, since the menu bar is app-wide.
export const installMenuBar = async ({ menu, roles }: BuiltMenuBar) => {
  await menu.setAsAppMenu();
  await Promise.all(
    roles.map(({ role, submenu }) =>
      role === MENU_BAR_ROLE.WINDOW
        ? submenu.setAsWindowsMenuForNSApp()
        : submenu.setAsHelpMenuForNSApp(),
    ),
  );
};
