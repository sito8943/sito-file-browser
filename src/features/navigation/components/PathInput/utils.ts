// Completing to a folder appends the separator so the next Tab lists its children.
export const withTrailingSlash = (path: string) =>
  path.endsWith("/") ? path : `${path}/`;
