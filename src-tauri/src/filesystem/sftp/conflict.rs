// Taken names in transfers with a server: finding them, and giving a finished copy its final name.
//
// A server has no Trash, so an item replaced there is gone for good. It is only deleted once the new
// one is in its place.

use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use futures_util::future::join_all;
use russh_sftp::client::error::Error as SftpError;
use russh_sftp::client::SftpSession;
use russh_sftp::protocol::StatusCode;
use tauri::AppHandle;

use super::links::safe_child_name;
use super::{
    base_name, is_in_remote_dir, is_inside_remote, remote_child, remote_url, remove_tree, resolve,
    session_for, unique_remote, RemoteSession, Target,
};
use crate::filesystem::conflict::{
    can_replace, NameConflict, OnConflict, NAME_TAKEN, REPLACE_LOSES_SOURCE,
};
use crate::filesystem::copy::MAX_NAME_ATTEMPTS;
use crate::filesystem::fs::{build_dir_entry, name_is_taken, remote_dir_entry, DirEntry};

// Hidden prefix of an item set aside while the new one takes its place.
const REPLACED_PREFIX: &str = ".sfb-replaced-";

// Names looked up at the same time, so many items on a distant server don't take one trip each.
const LOOKUPS_AT_ONCE: usize = 16;

// Where an item goes on a server, and what to do if its name is taken.
#[derive(Clone, Copy)]
pub(super) struct Destination<'a> {
    pub(super) dir: &'a str,
    pub(super) name: &'a str,
    pub(super) on_conflict: OnConflict,
}

impl Destination<'_> {
    pub(super) fn path(&self) -> String {
        remote_child(self.dir, self.name)
    }
}

// Where an item ended up on a server.
#[derive(Debug, PartialEq, Eq)]
pub(super) struct PlacedRemote {
    pub(super) dest: String,
    // What is left of the replaced item when it couldn't be deleted completely.
    pub(super) leftover: Option<String>,
}

// The item being transferred.
#[derive(Clone, Copy)]
pub(super) enum Source<'a> {
    Local(&'a Path),
    Remote(&'a SftpSession, &'a str),
}

// Whether something has this path. A broken link counts.
pub(super) async fn is_taken(sftp: &SftpSession, path: &str) -> Result<bool, String> {
    match sftp.symlink_metadata(path).await {
        Ok(_) => Ok(true),
        Err(SftpError::Status(status)) if status.status_code == StatusCode::NoSuchFile => Ok(false),
        Err(e) => Err(format!("stat failed: {e}")),
    }
}

// Refuse what can't work before copying anything. `same_host_source` is the source when it is on
// the server of `to`.
pub(super) async fn check(
    sftp: &SftpSession,
    same_host_source: Option<&str>,
    to: Destination<'_>,
) -> Result<(), String> {
    if to.on_conflict == OnConflict::KeepBoth || !is_taken(sftp, &to.path()).await? {
        return Ok(());
    }
    if to.on_conflict == OnConflict::Fail {
        return Err(NAME_TAKEN.to_string());
    }
    match same_host_source {
        Some(source) if !can_replace_remote(sftp, source, to.dir, to.name).await => {
            Err(REPLACE_LOSES_SOURCE.to_string())
        }
        _ => Ok(()),
    }
}

// Refuse a replacement that would destroy the source although it seems to be somewhere else: two
// saved connections, or a connection and this computer, can lead to the same files. `partial` is the
// finished copy, whose unique name gives that away when it shows up on the source's side.
pub(super) async fn ensure_source_survives(
    source: Source<'_>,
    partial: &str,
    dir: &str,
    name: &str,
) -> Result<(), String> {
    let survives = match source {
        Source::Local(source) => {
            !name_is_taken(Path::new(partial)) || can_replace(source, &Path::new(dir).join(name))
        }
        Source::Remote(sftp, source) => {
            sftp.symlink_metadata(partial).await.is_err()
                || can_replace_remote(sftp, source, dir, name).await
        }
    };
    if survives {
        Ok(())
    } else {
        Err(REPLACE_LOSES_SOURCE.to_string())
    }
}

// Whether deleting the item called `name` in `dir` leaves `source` untouched, both on this server.
// It must not be the source, contain it, or be what a source link points to. SFTP can't tell whether
// two paths are the same item, so they are compared as text after the server has resolved their
// links, ignoring case for servers that do. When in doubt, no.
async fn can_replace_remote(sftp: &SftpSession, source: &str, dir: &str, name: &str) -> bool {
    let source = source.trim_end_matches('/');
    let parent = match source.rsplit_once('/') {
        Some((parent, _)) if !parent.is_empty() => parent,
        _ => "/",
    };
    let (Ok(real_dir), Ok(real_parent)) =
        (sftp.canonicalize(dir).await, sftp.canonicalize(parent).await)
    else {
        return false;
    };
    let mut sources = vec![
        source.to_string(),
        remote_child(&real_parent, &base_name(source)),
    ];
    // A broken link leads nowhere.
    sources.extend(sftp.canonicalize(source).await.ok());
    let existing = [remote_child(dir, name), remote_child(&real_dir, name)];
    !existing.iter().any(|existing| {
        let existing = existing.to_lowercase();
        sources
            .iter()
            .any(|source| is_inside_remote(&existing, &source.to_lowercase()))
    })
}

// Give the item at `from` its final name, on the same server.
pub(super) async fn place_remote(
    sftp: &SftpSession,
    from: &str,
    to: Destination<'_>,
) -> Result<PlacedRemote, String> {
    let wanted = to.path();
    let taken = to.on_conflict != OnConflict::KeepBoth && is_taken(sftp, &wanted).await?;
    match to.on_conflict {
        OnConflict::Replace if taken => swap(sftp, from, wanted).await,
        OnConflict::Fail if taken => Err(NAME_TAKEN.to_string()),
        OnConflict::Fail => match sftp.rename(from, wanted.as_str()).await {
            Ok(()) => Ok(PlacedRemote {
                dest: wanted,
                leftover: None,
            }),
            Err(_) if is_taken(sftp, &wanted).await? => Err(NAME_TAKEN.to_string()),
            Err(e) => Err(rename_error(e)),
        },
        _ => keep_both(sftp, from, to).await,
    }
}

fn rename_error(error: SftpError) -> String {
    format!("could not give the item its final name: {error}")
}

// SFTP refuses to rename over an existing item.
async fn keep_both(
    sftp: &SftpSession,
    from: &str,
    to: Destination<'_>,
) -> Result<PlacedRemote, String> {
    for _ in 0..MAX_NAME_ATTEMPTS {
        let dest = unique_remote(sftp, to.dir, to.name).await?;
        match sftp.rename(from, dest.as_str()).await {
            Ok(()) => {
                return Ok(PlacedRemote {
                    dest,
                    leftover: None,
                })
            }
            // Someone took the name meanwhile: pick another one.
            Err(_) if sftp.symlink_metadata(dest.as_str()).await.is_ok() => {}
            Err(e) => return Err(rename_error(e)),
        }
    }
    Err(format!("could not find a free name for {}", to.name))
}

// Set the existing item aside, put the new one in its place, and only then delete the old one. If the
// new one can't take the place, the old one gets its name back.
async fn swap(sftp: &SftpSession, from: &str, existing: String) -> Result<PlacedRemote, String> {
    let dir = existing.rsplit_once('/').map_or("", |(dir, _)| dir);
    let id = uuid::Uuid::new_v4().simple();
    let aside = remote_child(dir, &format!("{REPLACED_PREFIX}{id}"));
    sftp.rename(existing.as_str(), aside.as_str())
        .await
        .map_err(|e| format!("could not replace the existing item: {e}"))?;

    if let Err(error) = sftp.rename(from, existing.as_str()).await {
        let error = rename_error(error);
        return Err(match sftp.rename(aside.as_str(), existing.as_str()).await {
            Ok(()) => error,
            Err(_) => format!("{error}. The item that was going to be replaced is now {aside}"),
        });
    }

    let leftover = match remove_tree(sftp, &aside).await {
        Ok(()) => None,
        Err(error) => {
            eprintln!("[sftp] could not remove {aside}: {error}");
            Some(aside)
        }
    };
    Ok(PlacedRemote {
        dest: existing,
        leftover,
    })
}

// The names in `sources` that are already taken in `dest_dir`, when a server is involved. Leaves out
// the same ones as the local version (see `find_name_conflicts_core`).
pub async fn find_name_conflicts(
    app: &AppHandle,
    sources: &[String],
    dest_dir: &str,
) -> Result<Vec<NameConflict>, String> {
    let dest = match resolve(dest_dir) {
        Target::Local(dir) => Folder::Local(PathBuf::from(dir)),
        Target::Remote { conn, path } => Folder::Remote {
            session: session_for(app, &conn).await?,
            conn,
            dir: path,
        },
    };
    let mut conflicts = Vec::new();
    for (source, name) in dest.taken(sources).await? {
        let (entry, can_replace) = match resolve(source) {
            Target::Local(path) => (build_dir_entry(PathBuf::from(path))?, true),
            Target::Remote { conn, path } => {
                let session = session_for(app, &conn).await?;
                let mut entry = describe(&session.sftp, &conn, &path).await?;
                // As the frontend knows it.
                entry.path = PathBuf::from(source);
                let can_replace = match &dest {
                    Folder::Remote {
                        conn: dest_conn,
                        dir,
                        ..
                    } if *dest_conn == conn => {
                        can_replace_remote(&session.sftp, &path, dir, &name).await
                    }
                    _ => true,
                };
                (entry, can_replace)
            }
        };
        let existing = dest.describe(&name).await?;
        let permanent = matches!(dest, Folder::Remote { .. });
        conflicts.push(NameConflict::new(entry, existing, can_replace, permanent));
    }
    Ok(conflicts)
}

// The destination folder of a transfer.
enum Folder {
    Local(PathBuf),
    Remote {
        session: Arc<RemoteSession>,
        conn: String,
        dir: String,
    },
}

impl Folder {
    // The sources whose name is taken here, with that name.
    async fn taken<'a>(&self, sources: &'a [String]) -> Result<Vec<(&'a String, String)>, String> {
        let named = sources.iter().map(|source| (source, base_name(source)));
        let taken = match self {
            // An unsafe name is refused later, by the download itself.
            Folder::Local(dir) => named
                .filter(|(_, name)| safe_child_name(name).is_ok() && name_is_taken(&dir.join(name)))
                .collect(),
            Folder::Remote { session, conn, dir } => {
                let named: Vec<_> = named
                    .filter(|(source, _)| match resolve(source) {
                        Target::Remote { conn: from, path } => {
                            from != *conn || !is_in_remote_dir(&path, dir)
                        }
                        Target::Local(_) => true,
                    })
                    .collect();
                taken_on_server(&session.sftp, dir, named).await?
            }
        };
        Ok(without_repeated(taken))
    }

    async fn describe(&self, name: &str) -> Result<DirEntry, String> {
        match self {
            Folder::Local(dir) => build_dir_entry(dir.join(name)),
            Folder::Remote { session, conn, dir } => {
                describe(&session.sftp, conn, &remote_child(dir, name)).await
            }
        }
    }
}

// Keep the items whose name is taken in `dir`.
async fn taken_on_server<T>(
    sftp: &SftpSession,
    dir: &str,
    items: Vec<(T, String)>,
) -> Result<Vec<(T, String)>, String> {
    let paths: Vec<String> = items
        .iter()
        .map(|(_, name)| remote_child(dir, name))
        .collect();
    let mut answers = Vec::with_capacity(paths.len());
    for some in paths.chunks(LOOKUPS_AT_ONCE) {
        let lookups: Vec<_> = some.iter().map(|path| is_taken(sftp, path)).collect();
        for answer in join_all(lookups).await {
            answers.push(answer?);
        }
    }
    let answered = items.into_iter().zip(answers);
    Ok(answered
        .filter_map(|(item, taken)| taken.then_some(item))
        .collect())
}

// Only the first of several sources with the same name is asked about: replacing for the next one
// would delete the item that was just copied. Ignores case, as the destination may.
fn without_repeated<T>(items: Vec<(T, String)>) -> Vec<(T, String)> {
    let mut seen = HashSet::new();
    items
        .into_iter()
        .filter(|(_, name)| seen.insert(name.to_lowercase()))
        .collect()
}

// An item on a server, following links like a local one does.
async fn describe(sftp: &SftpSession, conn: &str, path: &str) -> Result<DirEntry, String> {
    let meta = match sftp.metadata(path).await {
        Ok(meta) => meta,
        Err(_) => sftp
            .symlink_metadata(path)
            .await
            .map_err(|e| format!("stat failed: {e}"))?,
    };
    let mut entry = remote_dir_entry(
        base_name(path),
        remote_url(conn, path),
        meta.size.unwrap_or(0),
        meta.is_dir(),
        meta.mtime.unwrap_or(0) as u64,
        meta.atime.unwrap_or(0) as u64,
    );
    if meta.is_symlink() {
        entry.metadata.is_file = false;
        entry.metadata.is_broken_link = true;
    }
    Ok(entry)
}

#[cfg(all(test, unix))]
mod tests;
