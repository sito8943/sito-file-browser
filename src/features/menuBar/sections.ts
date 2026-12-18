import { t } from "@/lang";
import { KEYMAP_ACTION } from "@/shared/keymap";

import { MENU_BAR_ROLE } from "./constants";
import type { MenuBarSection } from "./types";
import { actionEntry, systemEntry } from "./utils";

const SEPARATOR = systemEntry("Separator");

// Declarative source for the macOS menu bar (HIG: every command is reachable from the menu bar).
// Our rows replay the action's live shortcut, so adding one here needs no new handler. Native rows
// (Edit's Copy/Paste, Hide, Quit, Minimize…) keep macOS behaviour, including text fields.
export const MENU_BAR_SECTIONS: readonly MenuBarSection[] = [
  {
    title: () => t.menuBar.app,
    entries: [
      systemEntry({ About: null }),
      SEPARATOR,
      actionEntry(KEYMAP_ACTION.OPEN_SETTINGS, () => t.menuBar.settings),
      SEPARATOR,
      systemEntry("Services"),
      SEPARATOR,
      systemEntry("Hide"),
      systemEntry("HideOthers"),
      systemEntry("ShowAll"),
      SEPARATOR,
      systemEntry("Quit"),
    ],
  },
  {
    title: () => t.menuBar.file,
    entries: [
      actionEntry(KEYMAP_ACTION.NEW_TAB, () => t.menuBar.newTab),
      actionEntry(KEYMAP_ACTION.NEW_WINDOW, () => t.menuBar.newWindow),
      actionEntry(KEYMAP_ACTION.NEW_FOLDER, () => t.menuBar.newFolder),
      SEPARATOR,
      actionEntry(KEYMAP_ACTION.PROPERTIES, () => t.menuBar.properties),
      actionEntry(KEYMAP_ACTION.RENAME, () => t.menuBar.rename),
      actionEntry(
        KEYMAP_ACTION.OPEN_IN_TERMINAL,
        () => t.menuBar.openInTerminal,
      ),
      actionEntry(KEYMAP_ACTION.COPY_PATH, () => t.menuBar.copyPath),
      SEPARATOR,
      actionEntry(KEYMAP_ACTION.TRASH, () => t.menuBar.trash),
      actionEntry(
        KEYMAP_ACTION.DELETE_PERMANENTLY,
        () => t.menuBar.deletePermanently,
      ),
      SEPARATOR,
      actionEntry(KEYMAP_ACTION.CLOSE_TAB, () => t.menuBar.closeTab),
      systemEntry("CloseWindow"),
    ],
  },
  {
    title: () => t.menuBar.edit,
    entries: [
      systemEntry("Undo"),
      systemEntry("Redo"),
      SEPARATOR,
      systemEntry("Cut"),
      systemEntry("Copy"),
      systemEntry("Paste"),
      systemEntry("SelectAll"),
      SEPARATOR,
      actionEntry(KEYMAP_ACTION.SEARCH, () => t.menuBar.find),
    ],
  },
  {
    title: () => t.menuBar.view,
    entries: [
      actionEntry(KEYMAP_ACTION.TOGGLE_VIEW, () => t.menuBar.cycleView),
      SEPARATOR,
      actionEntry(KEYMAP_ACTION.TOGGLE_SIDEBAR, () => t.menuBar.toggleSidebar),
      actionEntry(KEYMAP_ACTION.TOGGLE_INFO, () => t.menuBar.toggleInfo),
      actionEntry(KEYMAP_ACTION.TOGGLE_HIDDEN, () => t.menuBar.toggleHidden),
      SEPARATOR,
      actionEntry(KEYMAP_ACTION.ZOOM_IN, () => t.menuBar.zoomIn),
      actionEntry(KEYMAP_ACTION.ZOOM_OUT, () => t.menuBar.zoomOut),
      SEPARATOR,
      systemEntry("Fullscreen"),
    ],
  },
  {
    title: () => t.menuBar.go,
    entries: [
      actionEntry(KEYMAP_ACTION.NAV_BACK, () => t.menuBar.back),
      actionEntry(KEYMAP_ACTION.NAV_FORWARD, () => t.menuBar.forward),
      actionEntry(KEYMAP_ACTION.NAV_UP, () => t.menuBar.enclosingFolder),
      SEPARATOR,
      actionEntry(KEYMAP_ACTION.GO_HOME, () => t.menuBar.home),
      actionEntry(KEYMAP_ACTION.FOCUS_PATH, () => t.menuBar.goToPath),
    ],
  },
  {
    title: () => t.menuBar.window,
    role: MENU_BAR_ROLE.WINDOW,
    entries: [
      systemEntry("Minimize"),
      systemEntry("Maximize"),
      SEPARATOR,
      actionEntry(KEYMAP_ACTION.NEXT_TAB, () => t.menuBar.nextTab),
      actionEntry(KEYMAP_ACTION.PREV_TAB, () => t.menuBar.prevTab),
    ],
  },
  {
    title: () => t.menuBar.help,
    role: MENU_BAR_ROLE.HELP,
    entries: [
      actionEntry(KEYMAP_ACTION.HELP_SHORTCUTS, () => t.menuBar.shortcuts),
    ],
  },
];
