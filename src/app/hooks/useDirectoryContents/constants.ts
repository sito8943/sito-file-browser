// Coalesce bursts of filesystem events (a single move fires several) into one refresh.
export const DIRECTORY_WATCH_DEBOUNCE_MS = 150;

// Longest a folder that never stops changing (a download, a build) waits for its refresh.
export const DIRECTORY_WATCH_MAX_WAIT_MS = 750;

// macOS mounts external disks here; watching it lets us refresh the volume list when one is
// attached or removed.
export const VOLUMES_MOUNT_DIR = "/Volumes";

// A navigation only shows the loading spinner if the listing hasn't arrived within this window.
// Local folders read in a few ms (no flash); slow remotes (SFTP) cross it and get the spinner.
export const DIRECTORY_LOADING_SPINNER_DELAY_MS = 150;

// When a read (navigation OR a background refresh) stays pending past this, the folder is treated as
// "stalled": a non-blocking overlay appears offering a way out. This is the SMB-server-died case —
// reads on the dead mount block for the OS's full SMB timeout, so without this the app looks frozen
// on a stale/empty folder. Long enough that a merely-slow share doesn't trip it.
export const DIRECTORY_STALL_DELAY_MS = 4000;

// Fragments of a local read error that mean the folder is gone (moved, deleted, disk removed):
// ENOENT on macOS/Linux, file/path not found on Windows. Matched on the backend's io error text.
export const FOLDER_NOT_FOUND_ERRORS = [
  "(os error 2)",
  "(os error 3)",
] as const;
