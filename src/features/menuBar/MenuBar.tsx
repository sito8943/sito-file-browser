import { useMenuBar } from "./hooks/useMenuBar";

// The native macOS menu bar (renders nothing). Inside HotkeyProvider: its items replay shortcuts.
const MenuBar = () => {
  useMenuBar();
  return null;
};

export default MenuBar;
