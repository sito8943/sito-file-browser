import { SCHEME_PATH_RE } from "../../constants";

// Split a typed path into the folder to list and the partial last segment to match.
// `/Users/me/Doc` → { parent: "/Users/me", prefix: "Doc" }; `/Users/me/` → { parent: "/Users/me",
// prefix: "" }. Returns null for anything that isn't an absolute local path.
export const splitTypedPath = (
  typed: string,
): { parent: string; prefix: string } | null => {
  if (!typed.startsWith("/") || SCHEME_PATH_RE.test(typed)) return null;
  const idx = typed.lastIndexOf("/");
  return { parent: typed.slice(0, idx) || "/", prefix: typed.slice(idx + 1) };
};
