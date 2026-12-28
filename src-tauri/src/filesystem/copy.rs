// The local copy engine behind copy_entry / move_entry (fs.rs) and the CLI.
//
// * Links are copied as links, never followed, so a link loop can't recurse and a broken link
//   can't stop a copy.
// * Folders keep their dates and permissions (on macOS also tags, ACLs and flags).
// * The copy is written under a hidden temporary name next to its destination and renamed when it
//   is complete, so a failure never leaves half an item under the real name.

#[cfg(target_os = "macos")]
mod macos;
// Also compiled for tests on macOS, where the app itself never uses it.
#[cfg(any(not(target_os = "macos"), test))]
mod portable;

use std::ffi::OsStr;
use std::fs::{self, Metadata};
use std::io::{self, ErrorKind};
use std::path::{Path, PathBuf};

use super::conflict::{place, ConflictPolicy, Placed};
use super::fs::{entry_total_bytes, name_is_taken};
use super::transfers::{CancelFlag, TRANSFER_CANCELLED};

#[cfg(target_os = "macos")]
use macos::copy_tree;
#[cfg(not(target_os = "macos"))]
use portable::copy_tree;

// Hidden prefix of a copy in progress. One left behind by a crash is not removed on startup: it
// could belong to another window or to a running `sfb`.
const STAGING_PREFIX: &str = ".sfb-partial-";

// How often a destination name may be taken by someone else between choosing it and renaming.
pub(super) const MAX_NAME_ATTEMPTS: usize = 16;

// Folder permissions that let us fill or empty our own copy.
#[cfg(unix)]
const OWNER_ONLY: u32 = 0o700;

pub(super) const SPECIAL_FILE_ERROR: &str = "sockets, pipes and devices can't be copied";

// What stopped a copy, and on which item.
#[derive(Debug)]
struct CopyError {
    path: PathBuf,
    error: io::Error,
}

impl CopyError {
    fn new(path: &Path, error: io::Error) -> Self {
        CopyError {
            path: path.to_path_buf(),
            error,
        }
    }

    // Name the item only when it is not the one the user picked: the UI already names that one.
    fn describe(&self, source: &Path) -> String {
        if self.path == source {
            self.error.to_string()
        } else {
            format!("{}: {}", self.path.display(), self.error)
        }
    }
}

// Counts copied bytes, carries the user's cancel to the tree copies, and reports only when the whole percent changes, so a folder with thousands
// of files produces about 100 callbacks instead of one per file.
struct Reporter<'a> {
    done: u64,
    total: u64,
    last_percent: u64,
    sink: &'a mut dyn FnMut(u64, u64),
    cancel: &'a CancelFlag,
}

impl<'a> Reporter<'a> {
    fn start(total: u64, sink: &'a mut dyn FnMut(u64, u64), cancel: &'a CancelFlag) -> Self {
        sink(0, total);
        Reporter {
            done: 0,
            total,
            last_percent: 0,
            sink,
            cancel,
        }
    }

    fn is_cancelled(&self) -> bool {
        self.cancel.is_cancelled()
    }

    fn add(&mut self, bytes: u64) {
        self.done += bytes;
        if self.total == 0 {
            return;
        }
        // A file can grow while it is copied.
        let done = self.done.min(self.total);
        let percent = done.saturating_mul(100) / self.total;
        if percent != self.last_percent {
            self.last_percent = percent;
            (self.sink)(done, self.total);
        }
    }

    fn finish(self) {
        (self.sink)(self.total, self.total);
    }
}

// A new name for a copy in progress.
pub(super) fn staging_name() -> String {
    format!("{STAGING_PREFIX}{}", uuid::Uuid::new_v4().simple())
}

// The temporary item. Removed when dropped, unless it was moved to its final name.
pub(super) struct Staging {
    pub(super) path: PathBuf,
    placed: bool,
    unlocked: bool,
}

impl Staging {
    pub(super) fn new(dest_dir: &Path) -> Self {
        Staging {
            path: dest_dir.join(staging_name()),
            placed: false,
            unlocked: false,
        }
    }

    // Rename to the name `free_name` picks, never over an existing item. For copies that took no
    // protection from their original (see `rename_to`).
    pub(super) fn place_as(&mut self, free_name: impl Fn() -> PathBuf) -> io::Result<PathBuf> {
        for _ in 0..MAX_NAME_ATTEMPTS {
            let dest = free_name();
            match rename_new(&self.path, &dest) {
                Ok(()) => {
                    self.placed = true;
                    return Ok(dest);
                }
                // Someone took the name meanwhile: pick another one.
                Err(error) if error.kind() == ErrorKind::AlreadyExists => {}
                Err(error) => return Err(error),
            }
        }
        Err(ErrorKind::AlreadyExists.into())
    }

    // Like `place_as`, but to exactly `dest`. Can be called again with another path.
    pub(super) fn place_at(&mut self, dest: &Path) -> io::Result<()> {
        rename_new(&self.path, dest)?;
        self.placed = true;
        Ok(())
    }

    // Rename to exactly `dest`, never over an existing item. Can be called again with another path.
    fn rename_to(&mut self, source: &Path, dest: &Path) -> io::Result<()> {
        let mut renamed = rename_new(&self.path, dest);
        // The copy is as protected as its original (a locked file, or a "deny delete" rule like the
        // one on ~/Documents), and that forbids renaming it too.
        let denied = matches!(&renamed, Err(e) if e.kind() == ErrorKind::PermissionDenied);
        if denied && !self.unlocked {
            unlock(&self.path);
            self.unlocked = true;
            renamed = rename_new(&self.path, dest);
        }
        renamed?;
        self.placed = true;
        if self.unlocked {
            restore_attributes(source, dest);
        }
        Ok(())
    }
}

impl Drop for Staging {
    fn drop(&mut self) {
        if self.placed || !name_is_taken(&self.path) {
            return;
        }
        if remove_item(&self.path).is_ok() {
            return;
        }
        // Read-only folders and locked files inside the copy block their own removal.
        unlock_tree(&self.path);
        if let Err(error) = remove_item(&self.path) {
            eprintln!("[copy] could not remove {}: {}", self.path.display(), error);
        }
    }
}

// Copy `source` into `dest_dir`; `policy` decides what happens if `name` is taken. `progress` receives
// (copied bytes, total bytes). A cancel leaves nothing behind and returns TRANSFER_CANCELLED; once the
// copy has its final name it is too late to cancel and the copy counts as done.
pub(crate) fn copy_item(
    source: &Path,
    dest_dir: &Path,
    name: &OsStr,
    policy: &ConflictPolicy<'_>,
    progress: &mut dyn FnMut(u64, u64),
    cancel: &CancelFlag,
) -> Result<Placed, String> {
    let metadata = fs::symlink_metadata(source).map_err(|e| e.to_string())?;
    let mut reporter = Reporter::start(total_bytes(source, &metadata), progress, cancel);

    let mut staging = Staging::new(dest_dir);
    let copied = copy_tree(source, &staging.path, &mut reporter);
    // Checked first: a cancelled tree copy ends with an error of its own.
    if cancel.is_cancelled() {
        return Err(TRANSFER_CANCELLED.to_string());
    }
    copied.map_err(|e| e.describe(source))?;
    let placed = place(policy, dest_dir, name, &mut |dest| {
        staging.rename_to(source, dest)
    })
    .map_err(|e| e.to_string())?;

    reporter.finish();
    Ok(placed)
}

// Remove a file, link or folder tree. A link is removed itself, not what it points to.
pub(crate) fn remove_item(path: &Path) -> io::Result<()> {
    if fs::symlink_metadata(path)?.is_dir() {
        fs::remove_dir_all(path)
    } else {
        remove_file_or_link(path)
    }
}

#[cfg(not(windows))]
fn remove_file_or_link(path: &Path) -> io::Result<()> {
    fs::remove_file(path)
}

// Windows removes a link to a folder as a folder.
#[cfg(windows)]
fn remove_file_or_link(path: &Path) -> io::Result<()> {
    fs::remove_file(path).or_else(|error| fs::remove_dir(path).map_err(|_| error))
}

fn total_bytes(source: &Path, metadata: &Metadata) -> u64 {
    if metadata.is_dir() {
        entry_total_bytes(source)
    } else {
        copied_len(metadata)
    }
}

// Bytes an item adds to the progress: links and folders have a length too, but no data to copy.
fn copied_len(metadata: &Metadata) -> u64 {
    if metadata.is_file() {
        metadata.len()
    } else {
        0
    }
}

pub(super) fn is_special(metadata: &Metadata) -> bool {
    !(metadata.is_file() || metadata.is_dir() || metadata.is_symlink())
}

fn special_file_error() -> io::Error {
    io::Error::new(ErrorKind::Unsupported, SPECIAL_FILE_ERROR)
}

#[cfg(target_os = "macos")]
pub(super) fn rename_new(from: &Path, to: &Path) -> io::Result<()> {
    match macos::rename_exclusive(from, to) {
        // Not every volume can refuse an existing name by itself.
        Err(error) if error.raw_os_error() == Some(libc::ENOTSUP) => rename_checked(from, to),
        result => result,
    }
}

#[cfg(not(target_os = "macos"))]
pub(super) fn rename_new(from: &Path, to: &Path) -> io::Result<()> {
    rename_checked(from, to)
}

fn rename_checked(from: &Path, to: &Path) -> io::Result<()> {
    if name_is_taken(to) {
        return Err(ErrorKind::AlreadyExists.into());
    }
    fs::rename(from, to)
}

#[cfg(target_os = "macos")]
use macos::{restore_attributes, unlock};

#[cfg(not(target_os = "macos"))]
fn unlock(_path: &Path) {}

#[cfg(not(target_os = "macos"))]
fn restore_attributes(_source: &Path, _dest: &Path) {}

// Best effort, only for our own temporary copy: whatever stays locked shows up as an error when it
// is removed.
fn unlock_tree(path: &Path) {
    let Ok(metadata) = fs::symlink_metadata(path) else {
        return;
    };
    unlock(path);
    if !metadata.is_dir() {
        return;
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = fs::set_permissions(path, fs::Permissions::from_mode(OWNER_ONLY));
    }
    for entry in fs::read_dir(path).into_iter().flatten().flatten() {
        unlock_tree(&entry.path());
    }
}

#[cfg(all(test, unix))]
mod tests;
