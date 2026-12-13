import { useEffect } from "react";

// Reflects whether this window has focus as data-window-active="true|false" on <html>, so styles can
// follow macOS's key/inactive window states (e.g. selection turns grey in a background window — see
// the data-style="mac" block in theme.css). Uses DOM focus events: the webview gets blur/focus when
// the OS window loses/gains key status.
export const useWindowActive = () => {
  useEffect(() => {
    const root = document.documentElement;
    const apply = () => {
      root.dataset.windowActive = String(document.hasFocus());
    };

    apply();
    window.addEventListener("focus", apply);
    window.addEventListener("blur", apply);
    return () => {
      window.removeEventListener("focus", apply);
      window.removeEventListener("blur", apply);
    };
  }, []);
};
