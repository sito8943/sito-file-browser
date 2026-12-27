// Tree copy for the platforms without copyfile(3). Unlike macOS it keeps no extended attributes, and
// a cancel waits for the current file.

use std::fs::{self, Metadata};
use std::io;
use std::path::Path;

use super::{copied_len, is_special, special_file_error, CopyError, Reporter};

pub(super) fn copy_tree(
    source: &Path,
    dest: &Path,
    reporter: &mut Reporter<'_>,
) -> Result<(), CopyError> {
    let fail = |error| CopyError::new(source, error);
    if reporter.is_cancelled() {
        return Err(fail(io::ErrorKind::Interrupted.into()));
    }
    let metadata = fs::symlink_metadata(source).map_err(fail)?;

    if metadata.is_symlink() {
        return copy_link(source, dest).map_err(fail);
    }
    if is_special(&metadata) {
        return Err(fail(special_file_error()));
    }
    if metadata.is_dir() {
        fs::create_dir(dest).map_err(fail)?;
        for entry in fs::read_dir(source).map_err(fail)? {
            let entry = entry.map_err(fail)?;
            copy_tree(&entry.path(), &dest.join(entry.file_name()), reporter)?;
        }
        // After the contents: a read-only folder takes no files, and each one changes its date.
        copy_dates(&metadata, dest).map_err(fail)?;
        return fs::set_permissions(dest, metadata.permissions()).map_err(fail);
    }

    fs::copy(source, dest).map_err(fail)?;
    copy_dates(&metadata, dest).map_err(fail)?;
    reporter.add(copied_len(&metadata));
    Ok(())
}

#[cfg(unix)]
fn copy_link(source: &Path, dest: &Path) -> io::Result<()> {
    std::os::unix::fs::symlink(fs::read_link(source)?, dest)
}

#[cfg(windows)]
fn copy_link(source: &Path, dest: &Path) -> io::Result<()> {
    use std::os::windows::fs::{symlink_dir, symlink_file, FileTypeExt};
    let target = fs::read_link(source)?;
    if fs::symlink_metadata(source)?.file_type().is_symlink_dir() {
        symlink_dir(target, dest)
    } else {
        symlink_file(target, dest)
    }
}

#[cfg(unix)]
fn copy_dates(metadata: &Metadata, dest: &Path) -> io::Result<()> {
    let times = fs::FileTimes::new()
        .set_accessed(metadata.accessed()?)
        .set_modified(metadata.modified()?);
    match fs::File::open(dest).and_then(|file| file.set_times(times)) {
        // A file its owner can't read can't be opened here. Its data is copied; only the date isn't.
        Err(error) if error.kind() == io::ErrorKind::PermissionDenied => Ok(()),
        result => result,
    }
}

// fs::copy already keeps the dates of files there, and a folder can't be opened to set them.
#[cfg(windows)]
fn copy_dates(_metadata: &Metadata, _dest: &Path) -> io::Result<()> {
    Ok(())
}
