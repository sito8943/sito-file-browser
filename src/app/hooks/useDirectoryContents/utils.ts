import { t } from "@/lang";
import type { DirectoryLoadError } from "@/shared/models";
import {
  LOAD_ERROR_SOURCE,
  SFTP_SCHEME,
  SSH_HOST_KEY_CHANGED,
} from "@/shared/constants";

import { FOLDER_NOT_FOUND_ERRORS } from "./constants";

// Turn a failed listing into the notice's error. Remote (SFTP) failures keep their connection
// wording (a changed host key gets its own warning); local ones say whether the folder is gone
// or just unreadable. The raw text stays in `detail` for the copyable error code.
export const toLoadError = (
  target: string,
  err: unknown,
): DirectoryLoadError => {
  const detail = String(err);
  if (target.startsWith(SFTP_SCHEME))
    return {
      source: LOAD_ERROR_SOURCE.REMOTE,
      path: target,
      message: detail.includes(SSH_HOST_KEY_CHANGED)
        ? t.connections.hostKeyChanged
        : t.connections.listError(detail),
      detail,
      attempts: 1,
    };
  const notFound = FOLDER_NOT_FOUND_ERRORS.some((code) =>
    detail.includes(code),
  );
  return {
    source: LOAD_ERROR_SOURCE.LOCAL,
    path: target,
    message: notFound
      ? t.directory.loadError.notFound
      : t.directory.loadError.unreadable,
    detail,
    attempts: 1,
  };
};

// A reload of the same folder that fails again counts as a failed retry (the notice then shows the
// error code); a failure on another folder starts over.
export const nextLoadError = (
  previous: DirectoryLoadError | null,
  error: DirectoryLoadError | null,
): DirectoryLoadError | null => {
  if (!error) return null;
  if (previous?.path !== error.path) return error;
  return { ...error, attempts: previous.attempts + 1 };
};

// Run `callback` once calls to `trigger` pause for `waitMs`, or `maxWaitMs` after the first of them
// if they never pause.
export const debounceWithMaxWait = (
  callback: () => void,
  waitMs: number,
  maxWaitMs: number,
) => {
  let timer: number | undefined;
  let firstCallAt: number | null = null;

  const cancel = () => {
    window.clearTimeout(timer);
    firstCallAt = null;
  };
  const trigger = () => {
    const now = performance.now();
    firstCallAt ??= now;
    const untilMax = Math.max(0, firstCallAt + maxWaitMs - now);
    window.clearTimeout(timer);
    timer = window.setTimeout(
      () => {
        firstCallAt = null;
        callback();
      },
      Math.min(waitMs, untilMax),
    );
  };
  return { trigger, cancel };
};
