import { faFolderClosed, faLinkSlash } from "@fortawesome/free-solid-svg-icons";

import { LOAD_ERROR_SOURCE } from "@/shared/constants";
import { t } from "@/lang";

// Title and icon per failure source: a server that can't be reached vs a local folder.
export const LOAD_ERROR_NOTICE = {
  [LOAD_ERROR_SOURCE.REMOTE]: {
    icon: faLinkSlash,
    title: t.directory.loadError.remoteTitle,
  },
  [LOAD_ERROR_SOURCE.LOCAL]: {
    icon: faFolderClosed,
    title: t.directory.loadError.localTitle,
  },
} as const;

// The error code (raw backend error) appears only after a retry has failed too: on the first
// failure the plain-words message is enough.
export const LOAD_ERROR_CODE_MIN_ATTEMPTS = 2;
