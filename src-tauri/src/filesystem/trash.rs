// Moving an item to the system Trash and learning where it ended up.

use std::path::{Path, PathBuf};

// Move `path` to the Trash and return its real path there. The system picks another name when the
// Trash already has an item with the same one. None when the platform doesn't tell.
//
// Uses trashItemAtURL instead of asking Finder: that needs the Automation permission, which an
// unsigned or dev bundle may be denied. A volume without a Trash gives an error; nothing is deleted.
#[cfg(target_os = "macos")]
pub(super) fn move_to_trash(path: &Path) -> Result<Option<PathBuf>, String> {
    use objc2_foundation::{NSFileManager, NSString, NSURL};

    let path = std::path::absolute(path).map_err(|e| e.to_string())?;
    let text = path
        .to_str()
        .ok_or_else(|| "the file name is not valid text".to_string())?;
    objc2::rc::autoreleasepool(|_| {
        let url = NSURL::fileURLWithPath(&NSString::from_str(text));
        let mut in_trash = None;
        NSFileManager::defaultManager()
            .trashItemAtURL_resultingItemURL_error(&url, Some(&mut in_trash))
            .map_err(|e| e.localizedDescription().to_string())?;
        Ok(in_trash
            .and_then(|url| url.path())
            .map(|path| PathBuf::from(path.to_string())))
    })
}

#[cfg(not(target_os = "macos"))]
pub(super) fn move_to_trash(path: &Path) -> Result<Option<PathBuf>, String> {
    trash::delete(path).map_err(|e| e.to_string())?;
    Ok(None)
}
