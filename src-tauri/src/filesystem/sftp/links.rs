// Links and item names in transfers that involve a server (see the walkers in sftp.rs).
//
// A link is copied as a link with the same target, never followed, so a loop can't recurse and a
// link can't pull in files from somewhere else.

use std::io;
use std::path::Path;
use std::sync::atomic::{AtomicU64, Ordering};

use russh_sftp::client::fs::Metadata;
use russh_sftp::client::SftpSession;
use tokio::sync::OnceCell;

use crate::filesystem::copy::STAGING_PREFIX;

// Whether something on the server is neither a file, a folder nor a link. A server may leave the
// type out; that item is treated as a file.
pub(super) fn is_special(metadata: &Metadata) -> bool {
    metadata.permissions.is_some() && metadata.file_type().is_other()
}

// The name of an item inside a folder, as sent by a server. Refused when it could lead anywhere
// else: a malicious server could send "../../x" to write outside the destination.
pub(super) fn safe_child_name(name: &str) -> Result<&str, String> {
    let separator = name.contains('/') || (cfg!(windows) && name.contains(['\\', ':']));
    if separator || name.contains('\0') || matches!(name, "" | "." | "..") {
        return Err(format!("the server sent an unsafe file name: {name:?}"));
    }
    Ok(name)
}

// How a server reads the two paths of a "create link" request. The standard puts the link first;
// OpenSSH, the most common server, puts the target first.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum LinkOrder {
    LinkFirst,
    TargetFirst,
}

// The links of one transfer.
pub(super) struct Links {
    // Learned from the destination server when the first link is copied.
    order: OnceCell<LinkOrder>,
    // On the same host an absolute target still leads to the same item.
    same_host: bool,
    outside: AtomicU64,
}

impl Links {
    pub(super) fn new(same_host: bool) -> Self {
        Links {
            order: OnceCell::new(),
            same_host,
            outside: AtomicU64::new(0),
        }
    }

    // How many copied links point to something that was not copied with them.
    pub(super) fn outside(&self) -> u64 {
        self.outside.load(Ordering::Relaxed)
    }

    // Count a copied link. `depth` is explained in `points_outside`.
    pub(super) fn count(&self, depth: Option<usize>, target: &str) {
        if points_outside(depth, target, self.same_host) {
            self.outside.fetch_add(1, Ordering::Relaxed);
        }
    }

    // Create `link` on the server, pointing to `target`.
    pub(super) async fn create_remote(
        &self,
        sftp: &SftpSession,
        link: &str,
        target: &str,
    ) -> Result<(), String> {
        let dir = link.rsplit_once('/').map_or("", |(dir, _)| dir);
        let order = self
            .order
            .get_or_try_init(|| detect_link_order(sftp, dir))
            .await?;
        match order {
            LinkOrder::LinkFirst => sftp.symlink(link, target).await,
            LinkOrder::TargetFirst => sftp.symlink(target, link).await,
        }
        .map_err(|e| format!("could not create the link {link}: {e}"))
    }
}

// Whether a link stops working because its target is not copied with it. `depth` counts the folders
// between the copied folder and the link; None means that the link itself is the copied item.
fn points_outside(depth: Option<usize>, target: &str, same_host: bool) -> bool {
    if target.starts_with('/') || Path::new(target).is_absolute() {
        return !same_host;
    }
    let Some(mut level) = depth else {
        return true;
    };
    for part in target.split('/') {
        match part {
            "" | "." => {}
            ".." if level == 0 => return true,
            ".." => level -= 1,
            _ => level += 1,
        }
    }
    false
}

// Create a throwaway link in `dir` and see which of the two names became the link. Both names are
// our own, so a wrong guess can't touch anything else.
pub(super) async fn detect_link_order(
    sftp: &SftpSession,
    dir: &str,
) -> Result<LinkOrder, String> {
    let base = format!("{dir}/{STAGING_PREFIX}{}", uuid::Uuid::new_v4().simple());
    let first = format!("{base}-a");
    let second = format!("{base}-b");
    sftp.symlink(first.as_str(), second.as_str())
        .await
        .map_err(|e| format!("this server can't create links: {e}"))?;

    let (order, created) = if sftp.symlink_metadata(first.as_str()).await.is_ok() {
        (LinkOrder::LinkFirst, first)
    } else {
        (LinkOrder::TargetFirst, second)
    };
    sftp.remove_file(created.as_str())
        .await
        .map_err(|e| format!("could not remove the test link {created}: {e}"))?;
    Ok(order)
}

// The target of a local link, written the way servers expect it.
pub(super) fn read_local_link(link: &Path) -> Result<String, String> {
    let target = std::fs::read_link(link).map_err(|e| format!("{}: {e}", link.display()))?;
    let target = target
        .to_str()
        .ok_or_else(|| format!("{}: the link target is not valid text", link.display()))?;
    Ok(if cfg!(windows) {
        target.replace('\\', "/")
    } else {
        target.to_string()
    })
}

#[cfg(unix)]
pub(super) fn create_local_link(link: &Path, target: &str) -> io::Result<()> {
    std::os::unix::fs::symlink(target, link)
}

// Windows needs special permission, and must know whether the target is a file or a folder.
#[cfg(not(unix))]
pub(super) fn create_local_link(_link: &Path, _target: &str) -> io::Result<()> {
    Err(io::Error::new(
        io::ErrorKind::Unsupported,
        "links from a server can't be created on Windows",
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_that_leave_the_folder_are_refused() {
        for name in ["", ".", "..", "../x", "a/b", "/etc", "a\0b"] {
            assert!(safe_child_name(name).is_err(), "{name:?}");
        }
        for name in ["a.txt", "...", ".hidden", "with space", "..a"] {
            assert_eq!(safe_child_name(name), Ok(name));
        }
    }

    #[test]
    fn links_inside_the_copied_folder_keep_working() {
        assert!(!points_outside(Some(0), "a.txt", false));
        assert!(!points_outside(Some(0), ".", false));
        assert!(!points_outside(Some(1), "../a.txt", false));
        assert!(!points_outside(Some(0), "inner/../a.txt", false));
    }

    #[test]
    fn links_that_leave_the_copied_folder_are_noticed() {
        assert!(points_outside(Some(0), "../a.txt", false));
        assert!(points_outside(Some(1), "../../a.txt", true));
        assert!(points_outside(None, "a.txt", false));
        assert!(points_outside(Some(3), "/etc/hosts", false));
        assert!(!points_outside(Some(3), "/etc/hosts", true));
    }
}
