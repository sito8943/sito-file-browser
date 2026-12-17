import type { ReactNode } from "react";

export type PathFieldProps = {
  path: string;
  onCommit: (path: string) => void;
  // Passed to the breadcrumbs (see PathCrumbsProps); the editable input shows neither.
  leading?: ReactNode;
  trailing?: ReactNode;
};
