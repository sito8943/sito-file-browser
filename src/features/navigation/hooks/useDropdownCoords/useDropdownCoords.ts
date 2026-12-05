import { useLayoutEffect, useState, type RefObject } from "react";

import type { DropdownCoords } from "./types";

// Fixed-position coords for a portaled dropdown under `anchorRef`, measured while `open`. Observes
// resizes/scrolls so the menu follows the field when neighbouring controls or the window change.
// Stale coords while closed are harmless (the portal only renders while open).
export const useDropdownCoords = (
  anchorRef: RefObject<HTMLElement | null>,
  open: boolean,
  gap: number,
) => {
  const [coords, setCoords] = useState<DropdownCoords | null>(null);

  useLayoutEffect(() => {
    if (!open) return;
    const el = anchorRef.current;
    if (!el) return;
    const measure = () => {
      const rect = el.getBoundingClientRect();
      setCoords({ top: rect.bottom + gap, left: rect.left, width: rect.width });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure, true);
    };
  }, [anchorRef, open, gap]);

  return coords;
};
