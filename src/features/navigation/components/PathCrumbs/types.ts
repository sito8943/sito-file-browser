import type { ReactNode } from "react";

export type Crumb = { label: string; path: string };

export type PathCrumbsProps = {
  path: string;
  // Navigate to a crumb's ancestor path.
  onNavigate: (path: string) => void;
  // Clicking the empty area (not a crumb) switches to the editable path input.
  onEditRequest: () => void;
  // Drawn inside the box before the first crumb and after the last (the Windows style's house and
  // recent-folders chevron, as in File Explorer's address box).
  leading?: ReactNode;
  trailing?: ReactNode;
};

export type CrumbHomeProps = {
  onHome: () => void;
};
