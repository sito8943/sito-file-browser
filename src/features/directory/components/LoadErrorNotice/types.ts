import type { DirectoryLoadError } from "@/shared/models";

export type LoadErrorNoticeProps = {
  // Why the listing failed (message already localized by the loader).
  error: DirectoryLoadError;
  // Re-attempts the listing (a fresh connect for remotes).
  retry: () => void;
};
