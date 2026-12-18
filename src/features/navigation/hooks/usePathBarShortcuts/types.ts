export type UsePathBarShortcutsArgs = {
  goBack: () => void;
  goForward: () => void;
  goUp: () => void;
  goHome: () => void;
  toggleView: () => void;
  toggleHidden: () => void;
  toggleInfo: () => void;
  toggleSearch: () => void;
  // Open the path field for typing; disabled (null) where there is no path field.
  focusPath: (() => void) | null;
  // Clear the search and blur its persistent field on Escape.
  closeSearch: () => void;
  searchActive: boolean;
};
