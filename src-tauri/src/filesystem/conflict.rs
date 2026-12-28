// What a copy or move does when its name is already taken in the destination.

use std::ffi::OsStr;
use std::fs;
use std::io::{self, ErrorKind};
#[cfg(unix)]
use std::os::unix::fs::MetadataExt;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use tauri::AppHandle;

use super::copy::{rename_new, MAX_NAME_ATTEMPTS};
use super::fs::{build_dir_entry, name_is_taken, unique_dest, DirEntry};

// The user's choice, as the frontend sends it. "Skip" does not exist here: a skipped item is simply
// not sent.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum OnConflict {
    #[default]
    KeepBoth,
    Replace,
    Fail,
}

// Moves an item to the Trash and returns its real path there, when known.
pub type TrashItem<'a> = &'a (dyn Fn(&Path) -> Result<Option<PathBuf>, String> + Send + Sync);

// The same choice for the file operations. Replacing always goes with a way to trash the old item,
// so nothing is lost for good (and tests never touch the real Trash).
#[derive(Clone, Copy)]
pub enum ConflictPolicy<'a> {
    KeepBoth,
    Replace(TrashItem<'a>),
    Fail,
}

impl<'a> ConflictPolicy<'a> {
    pub fn new(choice: OnConflict, trash: TrashItem<'a>) -> Self {
        match choice {
            OnConflict::KeepBoth => ConflictPolicy::KeepBoth,
            OnConflict::Replace => ConflictPolicy::Replace(trash),
            OnConflict::Fail => ConflictPolicy::Fail,
        }
    }

    // For a server, where a replaced item can't go to the Trash.
    pub(super) fn choice(&self) -> OnConflict {
        match self {
            ConflictPolicy::KeepBoth => OnConflict::KeepBoth,
            ConflictPolicy::Replace(_) => OnConflict::Replace,
            ConflictPolicy::Fail => OnConflict::Fail,
        }
    }
}

// Marker returned by `Fail` when the name is taken.
pub const NAME_TAKEN: &str = "NAME_TAKEN";

pub(super) const REPLACE_LOSES_SOURCE: &str =
    "the existing item can't be replaced: it is, or contains, the one being copied or moved";

// Where an item ended up.
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct Placed {
    pub(crate) dest: PathBuf,
    // The item it replaced, when its place in the Trash is known.
    pub(crate) replaced_in_trash: Option<PathBuf>,
}

impl From<PathBuf> for Placed {
    fn from(dest: PathBuf) -> Self {
        Placed {
            dest,
            replaced_in_trash: None,
        }
    }
}

// Refuse what can't work before copying anything.
pub(crate) fn check(
    policy: &ConflictPolicy<'_>,
    source: &Path,
    dest_dir: &Path,
    name: &OsStr,
) -> Result<(), String> {
    let existing = dest_dir.join(name);
    if !name_is_taken(&existing) {
        return Ok(());
    }
    match policy {
        ConflictPolicy::KeepBoth => Ok(()),
        ConflictPolicy::Fail => Err(NAME_TAKEN.to_string()),
        ConflictPolicy::Replace(_) if can_replace(source, &existing) => Ok(()),
        ConflictPolicy::Replace(_) => Err(REPLACE_LOSES_SOURCE.to_string()),
    }
}

// Give an item its final name in `dest_dir`. `rename` puts it at the given path and must fail with
// AlreadyExists instead of overwriting.
pub(super) fn place(
    policy: &ConflictPolicy<'_>,
    dest_dir: &Path,
    name: &OsStr,
    rename: &mut dyn FnMut(&Path) -> io::Result<()>,
) -> io::Result<Placed> {
    let wanted = dest_dir.join(name);
    match policy {
        ConflictPolicy::Replace(trash) if name_is_taken(&wanted) => swap(wanted, trash, rename),
        ConflictPolicy::Fail => match rename(&wanted) {
            Ok(()) => Ok(wanted.into()),
            Err(error) if error.kind() == ErrorKind::AlreadyExists => {
                Err(io::Error::new(ErrorKind::AlreadyExists, NAME_TAKEN))
            }
            Err(error) => Err(error),
        },
        _ => keep_both(dest_dir, name, rename),
    }
}

fn keep_both(
    dest_dir: &Path,
    name: &OsStr,
    rename: &mut dyn FnMut(&Path) -> io::Result<()>,
) -> io::Result<Placed> {
    for _ in 0..MAX_NAME_ATTEMPTS {
        let dest = unique_dest(dest_dir, name);
        match rename(&dest) {
            Ok(()) => return Ok(dest.into()),
            // Someone took the name meanwhile: pick another one.
            Err(error) if error.kind() == ErrorKind::AlreadyExists => {}
            Err(error) => return Err(error),
        }
    }
    Err(ErrorKind::AlreadyExists.into())
}

// Trash the existing item and put the new one in its place. If that fails, the old one comes back
// and the original error is returned.
fn swap(
    existing: PathBuf,
    trash: TrashItem<'_>,
    rename: &mut dyn FnMut(&Path) -> io::Result<()>,
) -> io::Result<Placed> {
    let replaced_in_trash = trash(&existing).map_err(|e| {
        io::Error::other(format!(
            "could not move the existing item to the Trash: {e}"
        ))
    })?;
    let Err(error) = rename(&existing) else {
        return Ok(Placed {
            dest: existing,
            replaced_in_trash,
        });
    };
    let restored = replaced_in_trash.is_some_and(|path| rename_new(&path, &existing).is_ok());
    if restored {
        return Err(error);
    }
    Err(io::Error::other(format!(
        "{error}. The item that was going to be replaced is in the Trash"
    )))
}

// Whether trashing `existing` leaves the source untouched. It must not be the source, contain it,
// or be what a source link points to.
pub(super) fn can_replace(source: &Path, existing: &Path) -> bool {
    let written = std::path::absolute(source).ok();
    let real = fs::canonicalize(source).ok();
    // For a broken link, which has no real path of its own.
    let real_parent = source.parent().and_then(|dir| fs::canonicalize(dir).ok());
    ![written, real, real_parent]
        .iter()
        .flatten()
        .flat_map(|path| path.ancestors())
        .any(|path| is_same_entry(path, existing))
}

// Whether both paths are the same item itself: a link is not what it points to.
#[cfg(unix)]
fn is_same_entry(a: &Path, b: &Path) -> bool {
    match (fs::symlink_metadata(a), fs::symlink_metadata(b)) {
        (Ok(a), Ok(b)) => a.dev() == b.dev() && a.ino() == b.ino(),
        _ => false,
    }
}

#[cfg(not(unix))]
fn is_same_entry(a: &Path, b: &Path) -> bool {
    match (fs::canonicalize(a), fs::canonicalize(b)) {
        (Ok(a), Ok(b)) => a == b,
        _ => false,
    }
}

// Whether a rename from `source` into `dest_dir` can't work because they are on different volumes.
// False when that can't be known.
#[cfg(unix)]
pub(crate) fn on_different_volumes(source: &Path, dest_dir: &Path) -> bool {
    match (fs::symlink_metadata(source), fs::metadata(dest_dir)) {
        (Ok(source), Ok(dest_dir)) => source.dev() != dest_dir.dev(),
        _ => false,
    }
}

#[cfg(not(unix))]
pub(crate) fn on_different_volumes(_source: &Path, _dest_dir: &Path) -> bool {
    false
}

// A name that is already taken, with what the user needs to decide.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NameConflict {
    source: DirEntry,
    existing: DirEntry,
    // False when replacing would lose the source.
    can_replace: bool,
    // The existing item is on a server, which has no Trash: replacing it deletes it for good.
    permanent: bool,
}

impl NameConflict {
    pub(super) fn new(
        source: DirEntry,
        existing: DirEntry,
        can_replace: bool,
        permanent: bool,
    ) -> Self {
        NameConflict {
            source,
            existing,
            can_replace,
            permanent,
        }
    }
}

// The names in `sources` that are already taken in `dest_dir`. Left out, because they always keep
// both: an item copied into its own folder, and a second source with the same name as another one.
pub fn find_name_conflicts_core(
    sources: &[String],
    dest_dir: &str,
) -> Result<Vec<NameConflict>, String> {
    let dest_dir = Path::new(dest_dir);
    let mut conflicts: Vec<NameConflict> = Vec::new();
    for source in sources {
        // "link/" means the folder a link points to; this is about the link itself.
        let source: PathBuf = Path::new(source).components().collect();
        let Some(name) = source.file_name() else {
            continue;
        };
        let existing = dest_dir.join(name);
        let own_folder = source
            .parent()
            .is_some_and(|parent| super::fs::is_same_item(parent, dest_dir));
        let repeated = conflicts
            .iter()
            .any(|conflict| is_same_entry(&conflict.existing.path, &existing));
        if own_folder || repeated || !name_is_taken(&existing) {
            continue;
        }
        conflicts.push(NameConflict {
            can_replace: can_replace(&source, &existing),
            source: build_dir_entry(source)?,
            existing: build_dir_entry(existing)?,
            permanent: false,
        });
    }
    Ok(conflicts)
}

// The conflicts a copy or move would find.
#[tauri::command]
pub async fn find_name_conflicts(
    app: AppHandle,
    sources: Vec<String>,
    dest_dir: String,
) -> Result<Vec<NameConflict>, String> {
    let remote = |source: &String| super::sftp::involves_remote(source, &dest_dir);
    if sources.iter().any(remote) {
        return super::sftp::find_name_conflicts(&app, &sources, &dest_dir).await;
    }
    tauri::async_runtime::spawn_blocking(move || find_name_conflicts_core(&sources, &dest_dir))
        .await
        .map_err(|e| e.to_string())?
}

#[cfg(all(test, unix))]
mod tests;
