import { useEffect, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";

// Whether this window is maximized, kept in step with resizes (snap, double-click on the title bar,
// Win+Up), so the caption button shows Restore instead of Maximize.
export const useWindowMaximized = (): boolean => {
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    const appWindow = getCurrentWindow();
    let disposed = false;
    const refresh = () => {
      appWindow
        .isMaximized()
        .then((value) => {
          if (!disposed) setMaximized(value);
        })
        .catch((err) => console.error("Failed to read window state:\n" + err));
    };
    refresh();
    const unlisten = appWindow.onResized(refresh);
    return () => {
      disposed = true;
      void unlisten.then((stop) => stop());
    };
  }, []);

  return maximized;
};
