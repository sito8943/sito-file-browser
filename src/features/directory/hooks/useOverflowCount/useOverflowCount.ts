import { useLayoutEffect, useState, type RefObject } from "react";

// How many of a container's children fit entirely inside it, for a toolbar that shows what fits
// and moves the rest to an overflow menu. The container must clip (overflow: hidden) and may
// shrink; children that do not fit stay in place (hidden by the caller) so measuring never changes
// the layout. Re-measured whenever the container resizes or the children change (`childrenKey`,
// e.g. their keys joined).
export const useOverflowCount = (
  containerRef: RefObject<HTMLElement | null>,
  childrenKey: string,
) => {
  const [fitting, setFitting] = useState(0);

  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const measure = () => {
      const right = container.getBoundingClientRect().right;
      const children = Array.from(container.children);
      const firstOut = children.findIndex(
        (child) => child.getBoundingClientRect().right > right,
      );
      setFitting(firstOut === -1 ? children.length : firstOut);
    };

    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(container);
    return () => observer.disconnect();
  }, [containerRef, childrenKey]);

  return fitting;
};
