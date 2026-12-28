import { SFTP_SCHEME, TRANSFER_CANCELLED_ERROR } from "@/shared/constants";

export const isTransferCancelled = (err: unknown) =>
  String(err) === TRANSFER_CANCELLED_ERROR;

// Only local copies and moves can stop halfway; an SFTP transfer runs to its end.
export const isCancellable = (sources: string[], destDir: string) =>
  [destDir, ...sources].every((path) => !path.startsWith(SFTP_SCHEME));
