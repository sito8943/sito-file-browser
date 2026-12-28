import type { DirEntry } from "@/shared/models";
import { t } from "@/lang";

// What an entry is, in words: "Directory", "File" or "Broken link".
export const entryTypeLabel = ({ metadata }: DirEntry): string => {
  if (metadata.isDir) return t.common.directory;
  return metadata.isBrokenLink ? t.common.brokenLink : t.common.file;
};
