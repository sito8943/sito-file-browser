import type { RefObject } from "react";

export type PathSearchProps = {
  value: string;
  onChange: (value: string) => void;
  inputRef: RefObject<HTMLInputElement | null>;
  onFocusChange: (focused: boolean) => void;
};
