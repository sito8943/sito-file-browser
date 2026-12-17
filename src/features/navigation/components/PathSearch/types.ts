import type { RefObject } from "react";

export type PathSearchProps = {
  value: string;
  onChange: (value: string) => void;
  inputRef: RefObject<HTMLInputElement | null>;
  onFocusChange: (focused: boolean) => void;
  // Overrides the generic placeholder (the Windows style names the folder: "Search Documents").
  placeholder?: string;
};
