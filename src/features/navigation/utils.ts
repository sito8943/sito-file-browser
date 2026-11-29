import { homeDir } from "@tauri-apps/api/path";

// Expand a leading `~` / `~/` in a typed or pasted path to the local home directory, the way a
// shell would. Remote locations are always `sftp://` / `smb://` URLs, so a bare tilde is local.
// Names that merely start with a tilde (`~foo`) pass through untouched.
export const expandHome = async (path: string): Promise<string> => {
  const trimmed = path.trim();
  if (trimmed !== "~" && !trimmed.startsWith("~/")) return trimmed;
  const home = (await homeDir()).replace(/\/+$/, "");
  return home + trimmed.slice(1);
};
