// copyfile(3): copies a whole tree with its links, dates, permissions, ACLs, flags and extended
// attributes (tags, quarantine), and clones the files when both sides are on the same APFS volume.

use std::ffi::{c_char, c_int, c_void, CStr, CString, OsStr};
use std::fs;
use std::io;
use std::os::macos::fs::MetadataExt;
use std::os::unix::ffi::OsStrExt;
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use std::ptr;

use super::{copied_len, is_special, special_file_error, CopyError, Reporter, OWNER_ONLY};

const COPY_FLAGS: libc::copyfile_flags_t = libc::COPYFILE_ACL
    | libc::COPYFILE_STAT
    | libc::COPYFILE_XATTR
    | libc::COPYFILE_DATA
    | libc::COPYFILE_RECURSIVE
    | libc::COPYFILE_CLONE
    | libc::COPYFILE_NOFOLLOW_SRC;

const ATTRIBUTE_FLAGS: libc::copyfile_flags_t =
    libc::COPYFILE_ACL | libc::COPYFILE_STAT | libc::COPYFILE_NOFOLLOW;

// The user's "locked" flags, which also forbid renaming and removing.
const LOCK_FLAGS: u32 = libc::UF_IMMUTABLE | libc::UF_APPEND;

// <sys/acl.h> and <sys/stat.h>, not exported by our version of the libc crate.
const ACL_TYPE_EXTENDED: c_int = 0x100;
extern "C" {
    fn lchflags(path: *const c_char, flags: u32) -> c_int;
    fn acl_init(count: c_int) -> *mut c_void;
    fn acl_free(acl: *mut c_void) -> c_int;
    fn acl_set_link_np(path: *const c_char, acl_type: c_int, acl: *mut c_void) -> c_int;
}

struct State(libc::copyfile_state_t);

impl Drop for State {
    fn drop(&mut self) {
        // SAFETY: allocated by copyfile_state_alloc and freed only here.
        unsafe { libc::copyfile_state_free(self.0) };
    }
}

// What the status callback needs, handed to it through copyfile's context pointer.
struct Context<'a, 'b> {
    reporter: &'a mut Reporter<'b>,
    // Bytes of the current file already reported.
    file_done: u64,
    // Every folder made so far (source, copy), parents first.
    folders: Vec<(PathBuf, PathBuf)>,
    failure: Option<CopyError>,
}

impl Context<'_, '_> {
    fn stop(&mut self, path: PathBuf, error: io::Error) -> c_int {
        self.failure.get_or_insert(CopyError { path, error });
        libc::COPYFILE_QUIT
    }

    // copyfile finishes a folder too early: with COPYFILE_CLONE it protects a new folder before
    // filling it, and it creates links after giving their folder its final date and permissions.
    // So folders stay writable during the copy and get their attributes at the end.
    fn restore_folders(&self) {
        // Children first: a parent may end up unreadable.
        for (source, dest) in self.folders.iter().rev() {
            restore_attributes(source, dest);
        }
    }

    fn file_progress(&mut self, copied: u64) {
        self.reporter.add(copied.saturating_sub(self.file_done));
        self.file_done = self.file_done.max(copied);
    }
}

fn c_path(path: &Path) -> io::Result<CString> {
    CString::new(path.as_os_str().as_bytes()).map_err(io::Error::from)
}

// SAFETY: `raw` must be null or a NUL-terminated path, as the ones copyfile passes to its callback.
unsafe fn path_from(raw: *const c_char) -> PathBuf {
    if raw.is_null() {
        return PathBuf::new();
    }
    PathBuf::from(OsStr::from_bytes(unsafe { CStr::from_ptr(raw) }.to_bytes()))
}

// Whether items can be created in this folder, with permissions, ACL and lock flags all counted.
fn is_writable(folder: &Path) -> bool {
    // SAFETY: a valid NUL-terminated path.
    c_path(folder)
        .is_ok_and(|path| unsafe { libc::access(path.as_ptr(), libc::W_OK | libc::X_OK) } == 0)
}

// Let a protected folder take its contents. A failure here shows up as an error on those contents.
fn open_up(folder: &Path) {
    if !is_writable(folder) {
        unlock(folder);
        let _ = fs::set_permissions(folder, fs::Permissions::from_mode(OWNER_ONLY));
    }
}

fn check(result: c_int) -> io::Result<()> {
    if result == 0 {
        Ok(())
    } else {
        Err(io::Error::last_os_error())
    }
}

pub(super) fn copy_tree(
    source: &Path,
    dest: &Path,
    reporter: &mut Reporter<'_>,
) -> Result<(), CopyError> {
    let fail = |error| CopyError::new(source, error);
    let from = c_path(source).map_err(fail)?;
    let to = c_path(dest).map_err(fail)?;
    let mut context = Context {
        reporter,
        file_done: 0,
        folders: Vec::new(),
        failure: None,
    };

    // SAFETY: the paths, the state and the context outlive the copyfile call, which runs the
    // callback on this thread only. The context is not touched here until the call returns.
    let result = unsafe {
        let state = State(libc::copyfile_state_alloc());
        if state.0.is_null() {
            return Err(fail(io::Error::last_os_error()));
        }
        let callback: extern "C" fn(
            c_int,
            c_int,
            libc::copyfile_state_t,
            *const c_char,
            *const c_char,
            *mut c_void,
        ) -> c_int = on_status;
        check(libc::copyfile_state_set(
            state.0,
            libc::COPYFILE_STATE_STATUS_CB as u32,
            callback as *const c_void,
        ))
        .map_err(fail)?;
        check(libc::copyfile_state_set(
            state.0,
            libc::COPYFILE_STATE_STATUS_CTX as u32,
            ptr::addr_of_mut!(context).cast::<c_void>(),
        ))
        .map_err(fail)?;
        check(libc::copyfile(
            from.as_ptr(),
            to.as_ptr(),
            state.0,
            COPY_FLAGS,
        ))
    };

    match context.failure.take() {
        Some(failure) => Err(failure),
        None => {
            result.map_err(fail)?;
            context.restore_folders();
            Ok(())
        }
    }
}

extern "C" fn on_status(
    what: c_int,
    stage: c_int,
    state: libc::copyfile_state_t,
    source: *const c_char,
    dest: *const c_char,
    context: *mut c_void,
) -> c_int {
    // First of all: any other call may overwrite errno.
    let error = io::Error::last_os_error();
    // SAFETY: copy_tree passes a live Context and doesn't use it while copyfile runs.
    let context = unsafe { &mut *context.cast::<Context>() };
    if context.reporter.is_cancelled() {
        return libc::COPYFILE_QUIT;
    }
    // SAFETY: see path_from.
    let (path, dest) = unsafe { (path_from(source), path_from(dest)) };

    match (what, stage) {
        // A volume that keeps no extended attributes must still take the file itself.
        (libc::COPYFILE_COPY_XATTR, _) => libc::COPYFILE_CONTINUE,
        // "Continue" would skip the item and report success, and a move would then delete a source
        // that has no complete copy.
        (libc::COPYFILE_RECURSE_ERROR, _) | (_, libc::COPYFILE_ERR) => context.stop(path, error),
        (libc::COPYFILE_RECURSE_DIR, libc::COPYFILE_FINISH) => {
            open_up(&dest);
            context.folders.push((path, dest));
            libc::COPYFILE_CONTINUE
        }
        (libc::COPYFILE_RECURSE_DIR_CLEANUP, libc::COPYFILE_FINISH) => {
            open_up(&dest);
            libc::COPYFILE_CONTINUE
        }
        (libc::COPYFILE_RECURSE_FILE, libc::COPYFILE_START) => {
            context.file_done = 0;
            match path.symlink_metadata() {
                // Opening a pipe would wait forever for its other end.
                Ok(metadata) if is_special(&metadata) => context.stop(path, special_file_error()),
                _ => libc::COPYFILE_CONTINUE,
            }
        }
        (libc::COPYFILE_COPY_DATA, libc::COPYFILE_PROGRESS) => {
            let mut copied: libc::off_t = 0;
            // SAFETY: COPYFILE_STATE_COPIED writes one off_t.
            unsafe {
                libc::copyfile_state_get(
                    state,
                    libc::COPYFILE_STATE_COPIED as u32,
                    ptr::addr_of_mut!(copied).cast::<c_void>(),
                )
            };
            context.file_progress(u64::try_from(copied).unwrap_or(0));
            libc::COPYFILE_CONTINUE
        }
        // A cloned file reports no data progress, so its size is counted when it is finished.
        (libc::COPYFILE_RECURSE_FILE, libc::COPYFILE_FINISH) => {
            if let Ok(metadata) = path.symlink_metadata() {
                context.file_progress(copied_len(&metadata));
            }
            libc::COPYFILE_CONTINUE
        }
        _ => libc::COPYFILE_CONTINUE,
    }
}

// Rename that fails with AlreadyExists instead of replacing the item at `to`.
pub(super) fn rename_exclusive(from: &Path, to: &Path) -> io::Result<()> {
    let (from, to) = (c_path(from)?, c_path(to)?);
    // SAFETY: both are valid NUL-terminated paths.
    check(unsafe { libc::renamex_np(from.as_ptr(), to.as_ptr(), libc::RENAME_EXCL) })
}

// Take the lock flags and the ACL off an item, so it can be renamed or removed. Best effort: the
// caller retries and reports what still fails.
pub(super) fn unlock(path: &Path) {
    let (Ok(metadata), Ok(c_path)) = (path.symlink_metadata(), c_path(path)) else {
        return;
    };
    let flags = metadata.st_flags();
    // SAFETY: a valid path, and an ACL that is freed after its only use.
    unsafe {
        if flags & LOCK_FLAGS != 0 {
            lchflags(c_path.as_ptr(), flags & !LOCK_FLAGS);
        }
        let empty = acl_init(0);
        if !empty.is_null() {
            acl_set_link_np(c_path.as_ptr(), ACL_TYPE_EXTENDED, empty);
            acl_free(empty);
        }
    }
}

// Give `dest` the flags, ACL, permissions and dates of `source` again. Its contents are already
// complete, so a failure here is logged instead of discarding the copy.
pub(super) fn restore_attributes(source: &Path, dest: &Path) {
    let result = c_path(source).and_then(|from| {
        let to = c_path(dest)?;
        // SAFETY: both are valid NUL-terminated paths; a null state is allowed.
        check(unsafe {
            libc::copyfile(from.as_ptr(), to.as_ptr(), ptr::null_mut(), ATTRIBUTE_FLAGS)
        })
    });
    if let Err(error) = result {
        eprintln!(
            "[copy] could not restore the attributes of {}: {}",
            dest.display(),
            error
        );
    }
}
