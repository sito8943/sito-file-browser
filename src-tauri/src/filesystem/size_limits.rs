// Where a folder-size walk stops. Shared by the size index (index.rs) and dir_size_core.

use std::fs::{self, Metadata};
use std::path::Path;

// macOS shows the whole Data volume here a second time: /Users and /System/Volumes/Data/Users are
// the same folder, on the same device number, so the disk check can't tell them apart.
const DATA_VOLUME: &str = "/System/Volumes/Data";

// st_flags bit of an item whose contents are only in the cloud (<sys/stat.h>; libc lacks it).
#[cfg(target_os = "macos")]
const SF_DATALESS: u32 = 0x4000_0000;

// The disk a folder is on. Without a portable equivalent, other platforms see a single one.
#[cfg(unix)]
pub(crate) fn device_of(metadata: &Metadata) -> u64 {
    use std::os::unix::fs::MetadataExt;
    metadata.dev()
}

#[cfg(not(unix))]
pub(crate) fn device_of(_metadata: &Metadata) -> u64 {
    0
}

// Listing such a folder makes macOS download it, so it counts as empty until the user opens it.
#[cfg(target_os = "macos")]
pub(crate) fn is_dataless(metadata: &Metadata) -> bool {
    use std::os::macos::fs::MetadataExt;
    metadata.st_flags() & SF_DATALESS != 0
}

#[cfg(not(target_os = "macos"))]
pub(crate) fn is_dataless(_metadata: &Metadata) -> bool {
    false
}

// Whether a folder has a size of its own that its parent (on `parent_device`) doesn't include:
// another disk mounted there, or the second view of the Data volume.
fn is_separate(path: &Path, metadata: &Metadata, parent_device: u64) -> bool {
    device_of(metadata) != parent_device || path == Path::new(DATA_VOLUME)
}

pub(crate) fn is_separate_from_parent(path: &Path) -> bool {
    let Some(parent) = path.parent() else {
        return false;
    };
    match (fs::metadata(path), fs::metadata(parent)) {
        (Ok(own), Ok(parent)) => is_separate(path, &own, device_of(&parent)),
        _ => false,
    }
}

// Whether a walk that is in a folder on `parent_device` goes into this child folder.
pub(crate) fn enters(path: &Path, metadata: &Metadata, parent_device: u64) -> bool {
    !is_separate(path, metadata, parent_device) && !is_dataless(metadata)
}

#[cfg(all(test, target_os = "macos"))]
mod tests {
    use super::*;

    #[test]
    fn walk_from_the_root_counts_each_disk_once() {
        let root = device_of(&fs::metadata("/").unwrap());
        let enters_from_root =
            |path: &str| enters(Path::new(path), &fs::metadata(path).unwrap(), root);

        assert!(enters_from_root("/Users"));
        assert!(enters_from_root("/System"));
        assert!(!enters_from_root("/dev"));
        assert!(!enters_from_root(DATA_VOLUME));
        assert!(is_separate_from_parent(Path::new(DATA_VOLUME)));
        // Opened directly, the Data volume is walked as usual.
        assert!(!is_separate_from_parent(Path::new(
            "/System/Volumes/Data/Users"
        )));
    }
}
