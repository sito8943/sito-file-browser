import type { ReactNode } from "react";

export type SystemIconsProviderProps = {
  // True only for the native interface style on macOS; otherwise no system icon is requested.
  enabled: boolean;
  children: ReactNode;
};
