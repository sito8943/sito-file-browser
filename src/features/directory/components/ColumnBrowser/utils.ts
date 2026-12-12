import { SFTP_SCHEME } from "@/shared/constants";
import { DirEntry } from "@/shared/models";

import { sortEntries, type Sort } from "../../sort";

const stripTrailingSlashes = (path: string) => path.replace(/\/+$/, "");

// Two spellings of the same folder (`sftp://id/` vs `sftp://id`, `/a/` vs `/a`) compare equal.
export const sameDir = (a: string, b: string) =>
  stripTrailingSlashes(a) === stripTrailingSlashes(b);

// True when `path` is `root` or lies anywhere below it.
export const isWithinDir = (path: string, root: string) =>
  sameDir(path, root) ||
  stripTrailingSlashes(path).startsWith(`${stripTrailingSlashes(root)}/`);

// Column view needs a parent chain to draw: real POSIX folders and SFTP URLs have one. Volumes
// (""), Recents, Tags and Windows drive paths fall back to the list layout.
export const supportsColumns = (path: string) =>
  path.startsWith("/") || path.startsWith(SFTP_SCHEME);

// Every ancestor of `path`, root first, excluding `path` itself. SFTP ancestors keep their
// `sftp://<connection>` prefix: treated as POSIX, the URL would yield `/sftp:`-style local paths.
export const ancestorDirs = (path: string): string[] => {
  const remote = path.startsWith(SFTP_SCHEME);
  let prefix = "";
  let rest = path;
  if (remote) {
    const afterScheme = path.slice(SFTP_SCHEME.length);
    const separator = afterScheme.indexOf("/");
    prefix = `${SFTP_SCHEME}${separator === -1 ? afterScheme : afterScheme.slice(0, separator)}`;
    rest = separator === -1 ? "" : afterScheme.slice(separator);
  }
  const segments = rest.split("/").filter(Boolean);
  const dirs = [`${prefix}/`];
  let accumulated = prefix;
  for (const segment of segments.slice(0, -1)) {
    accumulated += `/${segment}`;
    dirs.push(accumulated);
  }
  // At the root itself there is nothing above it.
  return segments.length ? dirs : [];
};

// The entries a side column shows: the same hidden-file rule and sort as the active column, so
// the columns read as one listing.
export const visibleColumnEntries = (
  entries: DirEntry[],
  showHidden: boolean,
  sort: Sort,
) =>
  sortEntries(
    entries.filter((entry) => showHidden || !entry.name.startsWith(".")),
    sort,
  );
