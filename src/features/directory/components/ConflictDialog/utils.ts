import type { DirEntry } from "@/shared/models";
import { formatBytes, formatDate } from "@/shared/utils";
import { t } from "@/lang";

// "12 KiB, modified 3/2/2026". A folder has no size here: adding it up could take long.
export const describeEntry = (
  { size, metadata }: DirEntry,
  dateFormat: string,
) => {
  const modified = formatDate(metadata.modified.secs_since_epoch, dateFormat);
  if (metadata.isDir) return t.conflict.folderDetails(modified);
  if (metadata.isBrokenLink) return t.conflict.brokenLinkDetails(modified);
  return t.conflict.fileDetails(formatBytes(size), modified);
};
