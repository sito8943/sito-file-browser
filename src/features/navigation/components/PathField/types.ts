import type { ReactNode } from "react";

export type PathFieldProps = {
  path: string;
  onCommit: (path: string) => void;
  // Passed to the breadcrumbs (see PathCrumbsProps); the editable input shows neither.
  leading?: ReactNode;
  trailing?: ReactNode;
  // Optional control of edit mode (e.g. the focus-path shortcut opens it). Left out, the field
  // manages it alone.
  editing?: boolean;
  onEditingChange?: (editing: boolean) => void;
};
