import {
  SYSTEM_ICON_BUNDLE_EXTENSIONS,
  SYSTEM_ICON_DOCUMENT_TYPE,
  SYSTEM_ICON_FOLDER_TYPE,
  SYSTEM_ICON_KEY,
  SYSTEM_ICON_PER_FILE_EXTENSIONS_WINDOWS,
  SYSTEM_ICON_SPECIAL_FOLDER_DEPTH,
  SYSTEM_ICON_SPECIAL_FOLDER_DEPTH_WINDOWS,
} from "@/shared/constants";

import { WINDOWS_ABSOLUTE_PATH } from "./constants";

export const extensionOf = (name: string): string => {
  const dot = name.lastIndexOf(".");
  return dot > 0
    ? name
        .slice(dot + 1)
        .toLowerCase()
        .trim()
    : "";
};

// System-icon key for an entry under a native look (see SYSTEM_ICON_KEY): the Finder icon on macOS,
// the shell icon on Windows. Files share one icon per extension, except Windows files that carry
// their own (programs, shortcuts, .ico). Folders use the generic folder icon except bundles (apps,
// libraries) and shallow local folders (Desktop, Downloads, Applications, drives, …), which carry
// their own icon and are fetched per item. Remote (sftp://) entries never touch the local disk:
// type icons only.
export const systemEntryIconKey = (path: string, isDir: boolean): string => {
  const windowsPath = WINDOWS_ABSOLUTE_PATH.test(path);
  const segments = path.split(/[\\/]/).filter(Boolean);
  const ext = extensionOf(segments[segments.length - 1] ?? "");
  const local = path.startsWith("/") || windowsPath;
  if (!isDir) {
    if (windowsPath && SYSTEM_ICON_PER_FILE_EXTENSIONS_WINDOWS.has(ext))
      return `${SYSTEM_ICON_KEY.PATH}${path}`;
    return `${SYSTEM_ICON_KEY.TYPE}${ext || SYSTEM_ICON_DOCUMENT_TYPE}`;
  }
  const specialDepth = windowsPath
    ? SYSTEM_ICON_SPECIAL_FOLDER_DEPTH_WINDOWS
    : SYSTEM_ICON_SPECIAL_FOLDER_DEPTH;
  if (
    local &&
    (SYSTEM_ICON_BUNDLE_EXTENSIONS.has(ext) || segments.length <= specialDepth)
  )
    return `${SYSTEM_ICON_KEY.PATH}${path}`;
  return `${SYSTEM_ICON_KEY.TYPE}${SYSTEM_ICON_FOLDER_TYPE}`;
};
