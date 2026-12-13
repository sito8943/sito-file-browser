import {
  SYSTEM_ICON_BUNDLE_EXTENSIONS,
  SYSTEM_ICON_DOCUMENT_TYPE,
  SYSTEM_ICON_FOLDER_TYPE,
  SYSTEM_ICON_KEY,
  SYSTEM_ICON_SPECIAL_FOLDER_DEPTH,
} from "@/shared/constants";

export const extensionOf = (name: string): string => {
  const dot = name.lastIndexOf(".");
  return dot > 0
    ? name
        .slice(dot + 1)
        .toLowerCase()
        .trim()
    : "";
};

// Finder-icon key for an entry under the native macOS style (see SYSTEM_ICON_KEY). Files share one
// icon per extension; folders use the generic folder icon except bundles (apps, libraries) and
// shallow local folders (Desktop, Downloads, Applications, …), which carry their own icon and are
// fetched per item. Remote (sftp://) entries never touch the local disk: type icons only.
export const systemEntryIconKey = (path: string, isDir: boolean): string => {
  const segments = path.split("/").filter(Boolean);
  const ext = extensionOf(segments[segments.length - 1] ?? "");
  const local = path.startsWith("/");
  if (!isDir)
    return `${SYSTEM_ICON_KEY.TYPE}${ext || SYSTEM_ICON_DOCUMENT_TYPE}`;
  if (
    local &&
    (SYSTEM_ICON_BUNDLE_EXTENSIONS.has(ext) ||
      segments.length <= SYSTEM_ICON_SPECIAL_FOLDER_DEPTH)
  )
    return `${SYSTEM_ICON_KEY.PATH}${path}`;
  return `${SYSTEM_ICON_KEY.TYPE}${SYSTEM_ICON_FOLDER_TYPE}`;
};
