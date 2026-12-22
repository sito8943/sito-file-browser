//! Archive operations (compress / extract). The cores are shared by the Tauri GUI command wrappers
//! and the `sfb` CLI, matching the copy/move split in `fs.rs`: a sync `*_core` does the work and
//! reports byte progress through a generic `progress` sink, while the `#[tauri::command]` wrappers
//! run it on a blocking thread and forward progress to an IPC Channel.
//!
//! `.zip` is handled by the pure-Rust `zip` crate (no system binary). Every other format (`.7z`
//! to compress/extract, `.rar` extract-only) shells out to the system 7-Zip binary (detected on
//! PATH); without one those paths error with an install hint and the UI hides their actions.

use std::collections::HashMap;
use std::ffi::{OsStr, OsString};
use std::fs::{self, File};
use std::io::{Read, Write};
use std::path::{Component, Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, SystemTime};

use serde::Serialize;
use tauri::ipc::Channel;
use zip::extra_fields::ExtraField;
use zip::write::{FileOptions, SimpleFileOptions};
use zip::{AesMode, CompressionMethod, ZipArchive, ZipWriter};

use super::fs::{entry_total_bytes, unique_dest};

// Byte progress streamed to the frontend as an archive is written/read. Same shape as fs.rs's
// ProgressPayload (its fields are private), so the frontend reuses the CopyProgress channel type.
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ArchiveProgress {
    processed: u64,
    total: u64,
}

// Emit progress only when the whole-percent figure changes (mirrors fs::emit_progress), so a big
// tree yields ~100 callbacks instead of one per chunk.
fn emit_percent(
    processed: u64,
    total: u64,
    last_percent: &mut i32,
    progress: &mut dyn FnMut(u64, u64),
) {
    let percent = if total == 0 {
        100
    } else {
        ((processed.min(total) * 100) / total) as i32
    };
    if percent != *last_percent {
        *last_percent = percent;
        progress(processed, total);
    }
}

// Recursively add `src` to the zip. Entry names are relative to `base` (the parent of the original
// source) so a folder source recreates its own top directory on extraction and a file source lands
// at the archive root. Reads files in chunks, accumulating processed input bytes for progress.
fn add_entry(
    writer: &mut ZipWriter<File>,
    src: &Path,
    base: &Path,
    options: &FileOptions<()>,
    processed: &mut u64,
    total: u64,
    last_percent: &mut i32,
    progress: &mut dyn FnMut(u64, u64),
) -> Result<(), String> {
    // Zip entry paths always use forward slashes, regardless of the host OS.
    let name = src
        .strip_prefix(base)
        .map_err(|e| e.to_string())?
        .to_string_lossy()
        .replace('\\', "/");

    if src.is_dir() {
        if !name.is_empty() {
            writer
                .add_directory(format!("{}/", name), options.clone())
                .map_err(|e| e.to_string())?;
        }
        let mut entries: Vec<_> = fs::read_dir(src)
            .map_err(|e| e.to_string())?
            .filter_map(|e| e.ok())
            .map(|e| e.path())
            .collect();
        // Stable, deterministic ordering inside the archive.
        entries.sort();
        for path in entries {
            add_entry(
                writer,
                &path,
                base,
                options,
                processed,
                total,
                last_percent,
                progress,
            )?;
        }
    } else {
        writer
            .start_file(name, options.clone())
            .map_err(|e| e.to_string())?;
        let mut file = File::open(src).map_err(|e| e.to_string())?;
        let mut buf = [0u8; 65536];
        loop {
            let read = file.read(&mut buf).map_err(|e| e.to_string())?;
            if read == 0 {
                break;
            }
            writer.write_all(&buf[..read]).map_err(|e| e.to_string())?;
            *processed += read as u64;
            emit_percent(*processed, total, last_percent, progress);
        }
    }
    Ok(())
}

// Compress `sources` into a new `archive_name` (a *.zip file name) inside `dest_dir`, avoiding name
// collisions. `level` is the DEFLATE level 0..=9. When `password` is set, entries are encrypted with
// AES-256 (WinZip AE). Returns the created archive's path. Shared by the Tauri command and the CLI.
pub fn compress_entries_core(
    sources: &[String],
    dest_dir: &str,
    archive_name: &str,
    level: i64,
    password: Option<&str>,
    progress: &mut dyn FnMut(u64, u64),
) -> Result<String, String> {
    if sources.is_empty() {
        return Err("No entries to compress".to_string());
    }

    let dest = unique_dest(Path::new(dest_dir), std::ffi::OsStr::new(archive_name));
    let total: u64 = sources
        .iter()
        .map(|s| entry_total_bytes(Path::new(s)))
        .sum();
    progress(0, total);

    let file = File::create(&dest).map_err(|e| e.to_string())?;
    let mut writer = ZipWriter::new(file);
    // DEFLATE only takes levels 1..=9 (the zip crate rejects 0 with "Unsupported compression
    // level"), so level 0 means "no compression" and stores entries as-is.
    let level = level.clamp(0, 9);
    let (method, level) = if level == 0 {
        (CompressionMethod::Stored, None)
    } else {
        (CompressionMethod::Deflated, Some(level))
    };
    let mut options = SimpleFileOptions::default()
        .compression_method(method)
        .compression_level(level)
        .unix_permissions(0o644);
    // Empty password means "no encryption" — an empty AES password is meaningless.
    if let Some(pw) = password.filter(|p| !p.is_empty()) {
        options = options.with_aes_encryption(AesMode::Aes256, pw);
    }

    let mut processed = 0u64;
    let mut last_percent = 0i32;
    for source in sources {
        let src = Path::new(source);
        // Names are relative to the source's parent, so the entry keeps its own base name.
        let base = src.parent().unwrap_or(Path::new(""));
        add_entry(
            &mut writer,
            src,
            base,
            &options,
            &mut processed,
            total,
            &mut last_percent,
            progress,
        )?;
    }

    writer.finish().map_err(|e| e.to_string())?;
    progress(total, total);
    Ok(dest.to_string_lossy().into_owned())
}

// True if any entry in `archive` is encrypted, so the caller can prompt for a password before
// extracting. Reads entry metadata only (no decryption), so it needs no password itself.
pub fn archive_is_encrypted(archive: &str) -> Result<bool, String> {
    // Only .zip is read natively; every other format (7z, rar, …) is listed via the 7-Zip binary,
    // mirroring the extraction routing in extract_archive.
    if !archive.to_lowercase().ends_with(".zip") {
        return sevenzip_is_encrypted(archive);
    }
    let file = File::open(archive).map_err(|e| e.to_string())?;
    let mut zip = ZipArchive::new(file).map_err(|e| e.to_string())?;
    for i in 0..zip.len() {
        if let Ok(entry) = zip.by_index_raw(i) {
            if entry.encrypted() {
                return Ok(true);
            }
        }
    }
    Ok(false)
}

// Extract the zip `archive` into `dest_dir`, guarding against zip-slip. Encrypted entries are
// decrypted with `password` (a wrong/missing one surfaces as an error).
//
// `into_subfolder` chooses the layout:
//   * true  ("Extract to Folder") — everything lands inside one fresh, uniquely-named subfolder
//     named after the archive.
//   * false ("Extract Here") — the archive's TOP-LEVEL entries land directly in `dest_dir`, each
//     collision-safe on its own. So a single-file archive yields just that file, a group of files
//     yields those files loose, and a folder archive yields just that folder (it's already the
//     archive's top-level entry) — mirroring whatever was originally compressed.
//
// Returns the created top-level output paths (in first-seen order) for the reveal/select toast.
// Shared by command + CLI.
pub fn extract_archive_core(
    archive: &str,
    dest_dir: &str,
    password: Option<&str>,
    into_subfolder: bool,
    progress: &mut dyn FnMut(u64, u64),
) -> Result<Vec<String>, String> {
    let archive_path = Path::new(archive);
    let dest = Path::new(dest_dir);

    let file = File::open(archive_path).map_err(|e| e.to_string())?;
    let mut zip = ZipArchive::new(file).map_err(|e| e.to_string())?;

    // First pass: total uncompressed bytes (for a meaningful progress denominator).
    let mut total = 0u64;
    for i in 0..zip.len() {
        if let Ok(f) = zip.by_index_raw(i) {
            total += f.size();
        }
    }
    progress(0, total);

    // In subfolder mode, create the wrapping folder up front; every entry nests under it.
    let subfolder = if into_subfolder {
        let stem = archive_path
            .file_stem()
            .ok_or_else(|| "Invalid archive path".to_string())?;
        let dir = unique_dest(dest, stem);
        fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        Some(dir)
    } else {
        None
    };

    // Maps each archive top-level segment to its destination path (computed once, on first sight):
    // nested under the subfolder in "to folder" mode, or a uniquified path in `dest_dir` in "here"
    // mode. `outputs` keeps first-seen order for the toast.
    let mut top_map: HashMap<OsString, PathBuf> = HashMap::new();
    let mut outputs: Vec<String> = Vec::new();

    // Restored after every file is written: directory modes/times (writing children would
    // reset a folder's time, and a read-only folder would refuse them) and symlinks (created last
    // so no later entry can write through one to a path outside the destination).
    let mut dirs: Vec<(PathBuf, Option<u32>, Option<SystemTime>)> = Vec::new();
    let mut links: Vec<(PathBuf, PathBuf)> = Vec::new();
    // Downloaded archives carry macOS's quarantine flag; the extracted items inherit it, as with
    // Archive Utility, so Gatekeeper still checks an app that came out of the archive.
    let quarantine = quarantine_of(archive_path);
    if let Some(dir) = &subfolder {
        mark_quarantined(dir, quarantine.as_deref());
    }

    let mut processed = 0u64;
    let mut last_percent = 0i32;
    for i in 0..zip.len() {
        // Peek metadata (no decryption) to pick the right reader per entry — archives can mix
        // encrypted and plaintext files.
        let encrypted = zip
            .by_index_raw(i)
            .map(|e| e.encrypted())
            .unwrap_or(false);
        let mut entry = if encrypted {
            let pw = password
                .filter(|p| !p.is_empty())
                .ok_or_else(|| "Password required".to_string())?;
            zip.by_index_decrypt(i, pw.as_bytes())
                .map_err(|e| e.to_string())?
        } else {
            zip.by_index(i).map_err(|e| e.to_string())?
        };
        // enclosed_name() rejects absolute paths and `..` components (zip-slip protection).
        let rel = match entry.enclosed_name() {
            Some(p) => p,
            None => continue,
        };
        // First path component = the entry's top-level name (a file or a folder).
        let top = match rel.components().next() {
            Some(Component::Normal(s)) => s.to_os_string(),
            _ => continue,
        };
        // Resolve where that top-level name maps on disk (once per distinct name).
        let base = top_map.entry(top.clone()).or_insert_with(|| {
            let mapped = match &subfolder {
                Some(dir) => dir.join(&top),
                None => unique_dest(dest, &top),
            };
            outputs.push(mapped.to_string_lossy().into_owned());
            mapped
        });
        // Reattach the path below the top-level segment onto the mapped base. A root-level file has
        // no remainder, so it maps straight to `base` (joining an empty path would append a stray
        // separator and break File::create).
        let rest = rel.strip_prefix(Path::new(&top)).unwrap_or(Path::new(""));
        let out_path = if rest.as_os_str().is_empty() {
            base.clone()
        } else {
            base.join(rest)
        };

        let modified = entry_modified(&entry);
        let mode = entry.unix_mode().map(|m| m & UNIX_PERMISSION_BITS);

        if entry.is_dir() {
            fs::create_dir_all(&out_path).map_err(|e| e.to_string())?;
            mark_quarantined(&out_path, quarantine.as_deref());
            dirs.push((out_path, mode, modified));
            continue;
        }
        if let Some(parent) = out_path.parent() {
            fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        if entry.is_symlink() {
            // The entry's content is the link target (e.g. `Versions/Current` -> `A`).
            let mut target = Vec::new();
            entry.read_to_end(&mut target).map_err(|e| e.to_string())?;
            processed += target.len() as u64;
            emit_percent(processed, total, &mut last_percent, progress);
            links.push((out_path, link_target(target)));
            continue;
        }
        let mut out = File::create(&out_path).map_err(|e| e.to_string())?;
        let mut buf = [0u8; 65536];
        loop {
            let read = entry.read(&mut buf).map_err(|e| e.to_string())?;
            if read == 0 {
                break;
            }
            out.write_all(&buf[..read]).map_err(|e| e.to_string())?;
            processed += read as u64;
            emit_percent(processed, total, &mut last_percent, progress);
        }
        // Quarantine first: a read-only mode would refuse the attribute afterwards. Then keep the
        // executable bit (an app's binary won't launch without it) and the original date.
        mark_quarantined(&out_path, quarantine.as_deref());
        set_mode(&out, mode);
        if let Some(time) = modified {
            out.set_modified(time).ok();
        }
    }

    for (path, target) in links {
        make_symlink(&target, &path);
    }
    // Deepest first, so a parent's time is set after its children stop changing it.
    dirs.sort_by_key(|(path, _, _)| std::cmp::Reverse(path.components().count()));
    for (path, mode, modified) in dirs {
        restore_dir(&path, mode, modified);
    }

    progress(total, total);
    Ok(outputs)
}

// Permission bits (rwx for user/group/other plus setuid/setgid/sticky) of a zip entry's Unix mode;
// the file-type bits above them are dropped.
const UNIX_PERMISSION_BITS: u32 = 0o7777;
#[cfg(target_os = "macos")]
const QUARANTINE_ATTR: &str = "com.apple.quarantine";

// The entry's original modified time. Prefers the extended-timestamp field (UTC seconds, written
// by Info-ZIP/macOS); falls back to the MS-DOS field, which holds local wall-clock time.
fn entry_modified<R: Read>(entry: &zip::read::ZipFile<'_, R>) -> Option<SystemTime> {
    let utc = entry.extra_data_fields().find_map(|field| match field {
        ExtraField::ExtendedTimestamp(ts) => ts.mod_time(),
        _ => None,
    });
    if let Some(secs) = utc {
        return Some(SystemTime::UNIX_EPOCH + Duration::from_secs(u64::from(secs)));
    }
    entry.last_modified().and_then(local_dos_time)
}

// MS-DOS date/time (local wall clock) to a SystemTime, resolving the zone with mktime(3).
#[cfg(unix)]
fn local_dos_time(time: zip::DateTime) -> Option<SystemTime> {
    // SAFETY: tm is plain data; zeroed is a valid value and mktime only reads/normalises it.
    let mut tm: libc::tm = unsafe { std::mem::zeroed() };
    tm.tm_year = i32::from(time.year()) - 1900;
    tm.tm_mon = i32::from(time.month()) - 1;
    tm.tm_mday = i32::from(time.day());
    tm.tm_hour = i32::from(time.hour());
    tm.tm_min = i32::from(time.minute());
    tm.tm_sec = i32::from(time.second());
    tm.tm_isdst = -1; // Let mktime decide whether DST applied on that date.
    // SAFETY: tm is a valid, initialised struct.
    let secs = unsafe { libc::mktime(&mut tm) };
    let secs = u64::try_from(secs).ok()?;
    Some(SystemTime::UNIX_EPOCH + Duration::from_secs(secs))
}

#[cfg(not(unix))]
fn local_dos_time(_time: zip::DateTime) -> Option<SystemTime> {
    None
}

#[cfg(unix)]
fn link_target(bytes: Vec<u8>) -> PathBuf {
    use std::os::unix::ffi::OsStringExt;
    PathBuf::from(OsString::from_vec(bytes))
}

#[cfg(not(unix))]
fn link_target(bytes: Vec<u8>) -> PathBuf {
    PathBuf::from(String::from_utf8_lossy(&bytes).into_owned())
}

// Recreate a symlink. Best effort: if the path already exists (an entry was listed through the
// link) or the platform refuses, the link is skipped rather than failing the whole extraction.
#[cfg(unix)]
fn make_symlink(target: &Path, path: &Path) {
    std::os::unix::fs::symlink(target, path).ok();
}

#[cfg(not(unix))]
fn make_symlink(_target: &Path, _path: &Path) {}

#[cfg(unix)]
fn set_mode(file: &File, mode: Option<u32>) {
    use std::os::unix::fs::PermissionsExt;
    if let Some(mode) = mode {
        file.set_permissions(fs::Permissions::from_mode(mode)).ok();
    }
}

#[cfg(not(unix))]
fn set_mode(_file: &File, _mode: Option<u32>) {}

// A folder's original mode and date, applied once its contents are in place.
fn restore_dir(path: &Path, mode: Option<u32>, modified: Option<SystemTime>) {
    if let Some(time) = modified {
        if let Ok(dir) = File::open(path) {
            dir.set_modified(time).ok();
        }
    }
    #[cfg(unix)]
    if let Some(mode) = mode {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(path, fs::Permissions::from_mode(mode)).ok();
    }
    #[cfg(not(unix))]
    let _ = mode;
}

#[cfg(target_os = "macos")]
fn quarantine_of(archive: &Path) -> Option<Vec<u8>> {
    xattr::get(archive, QUARANTINE_ATTR).ok().flatten()
}

#[cfg(not(target_os = "macos"))]
fn quarantine_of(_archive: &Path) -> Option<Vec<u8>> {
    None
}

#[cfg(target_os = "macos")]
fn mark_quarantined(path: &Path, value: Option<&[u8]>) {
    if let Some(value) = value {
        xattr::set(path, QUARANTINE_ATTR, value).ok();
    }
}

#[cfg(not(target_os = "macos"))]
fn mark_quarantined(_path: &Path, _value: Option<&[u8]>) {}

// ---- 7z (shells out to the system 7-Zip binary) ---------------------------------------------
//
// Unlike the pure-Rust zip path, 7z support depends on a 7-Zip binary on PATH (7zz/7z/7za). When
// absent the UI hides the "To 7z" option and extraction of .7z surfaces an install hint. Progress
// is indeterminate (we don't parse the binary's stdout). Password uses -p plus -mhe (encrypt the
// header/file names too).

// First 7-Zip binary found on PATH, or None. `<bin> i` prints build info and exits 0, so a spawn
// error means the binary is missing.
pub fn sevenzip_bin() -> Option<String> {
    for cand in ["7zz", "7z", "7za"] {
        let ok = Command::new(cand)
            .arg("i")
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status()
            .map(|s| s.success())
            .unwrap_or(false);
        if ok {
            return Some(cand.to_string());
        }
    }
    None
}

// True if the system has a usable 7-Zip binary (so the frontend can show/hide the 7z option).
#[tauri::command]
pub async fn sevenzip_available() -> bool {
    tauri::async_runtime::spawn_blocking(|| sevenzip_bin().is_some())
        .await
        .unwrap_or(false)
}

// Compress `sources` into a new `.7z` `archive_name` inside `dest_dir` (collision-safe). `level` maps
// to -mx=0..9; a non-empty `password` encrypts contents and headers. Sources share a parent (they're
// a single-folder selection), so we run from that parent and pass base names — mirroring the zip
// path's entry naming (a folder keeps its top dir, a file lands at the archive root).
pub fn compress_7z_core(
    sources: &[String],
    dest_dir: &str,
    archive_name: &str,
    level: i64,
    password: Option<&str>,
) -> Result<String, String> {
    let bin = sevenzip_bin().ok_or_else(|| "7-Zip not found (install p7zip / 7-Zip)".to_string())?;
    if sources.is_empty() {
        return Err("No entries to compress".to_string());
    }
    let dest = unique_dest(Path::new(dest_dir), OsStr::new(archive_name));
    let parent = Path::new(&sources[0])
        .parent()
        .map(Path::to_path_buf)
        .unwrap_or_else(|| PathBuf::from("."));

    let mut args: Vec<String> = vec![
        "a".to_string(),
        dest.to_string_lossy().into_owned(),
        format!("-mx={}", level.clamp(0, 9)),
    ];
    if let Some(pw) = password.filter(|p| !p.is_empty()) {
        args.push(format!("-p{}", pw));
        args.push("-mhe=on".to_string());
    }
    for s in sources {
        let name = Path::new(s)
            .file_name()
            .ok_or_else(|| format!("Invalid source path: {}", s))?
            .to_string_lossy()
            .into_owned();
        args.push(name);
    }

    let output = Command::new(&bin)
        .current_dir(&parent)
        .args(&args)
        .stdin(Stdio::null())
        .output()
        .map_err(|e| e.to_string())?;
    if !output.status.success() {
        return Err(format!(
            "7z failed: {}",
            String::from_utf8_lossy(&output.stderr).trim()
        ));
    }
    Ok(dest.to_string_lossy().into_owned())
}

// True if a .7z archive is encrypted. `l -slt` lists per-entry properties; an encrypted entry shows
// "Encrypted = +". A header-encrypted archive can't be listed without the password, so the command
// fails — which we treat as encrypted (the UI will then prompt).
fn sevenzip_is_encrypted(archive: &str) -> Result<bool, String> {
    let bin = match sevenzip_bin() {
        Some(b) => b,
        None => return Ok(false),
    };
    let output = Command::new(&bin)
        .args(["l", "-slt", archive])
        .stdin(Stdio::null())
        .output()
        .map_err(|e| e.to_string())?;
    if !output.status.success() {
        return Ok(true);
    }
    let text = String::from_utf8_lossy(&output.stdout);
    Ok(text.lines().any(|l| l.trim() == "Encrypted = +"))
}

// Move the just-extracted temp tree into its final place, mirroring the zip layout choice:
// `into_subfolder` renames the whole temp dir to the archive stem; otherwise each top-level entry is
// moved into `dest` collision-safe. Returns the created top-level paths.
fn relocate_extracted(
    tmp: &Path,
    dest: &Path,
    stem: &OsStr,
    into_subfolder: bool,
) -> Result<Vec<String>, String> {
    if into_subfolder {
        let sub = unique_dest(dest, stem);
        fs::rename(tmp, &sub).map_err(|e| e.to_string())?;
        return Ok(vec![sub.to_string_lossy().into_owned()]);
    }
    let mut outputs = Vec::new();
    for entry in fs::read_dir(tmp).map_err(|e| e.to_string())? {
        let entry = entry.map_err(|e| e.to_string())?;
        let target = unique_dest(dest, &entry.file_name());
        fs::rename(entry.path(), &target).map_err(|e| e.to_string())?;
        outputs.push(target.to_string_lossy().into_owned());
    }
    Ok(outputs)
}

// Extract a .7z (or any format 7-Zip reads) into `dest_dir`, with the same here/to-folder layout and
// collision-safety as the zip path. Extracts into a temp dir first, then relocates. `-p` is always
// passed (empty if no password) so an encrypted archive errors instead of blocking on a stdin prompt.
pub fn extract_7z_core(
    archive: &str,
    dest_dir: &str,
    password: Option<&str>,
    into_subfolder: bool,
) -> Result<Vec<String>, String> {
    let bin = sevenzip_bin().ok_or_else(|| "7-Zip not found (install p7zip / 7-Zip)".to_string())?;
    let dest = Path::new(dest_dir);
    let stem = Path::new(archive)
        .file_stem()
        .ok_or_else(|| "Invalid archive path".to_string())?
        .to_os_string();

    let tmp = unique_dest(dest, OsStr::new(".sfb_7z_extract"));
    fs::create_dir_all(&tmp).map_err(|e| e.to_string())?;

    let mut args: Vec<String> = vec![
        "x".to_string(),
        archive.to_string(),
        format!("-o{}", tmp.to_string_lossy()),
        "-y".to_string(),
        "-bd".to_string(),
    ];
    match password.filter(|p| !p.is_empty()) {
        Some(pw) => args.push(format!("-p{}", pw)),
        None => args.push("-p".to_string()),
    }

    let output = Command::new(&bin)
        .args(&args)
        .stdin(Stdio::null())
        .output()
        .map_err(|e| e.to_string())?;
    if !output.status.success() {
        fs::remove_dir_all(&tmp).ok();
        return Err(format!(
            "7z extract failed: {}",
            String::from_utf8_lossy(&output.stderr).trim()
        ));
    }

    let result = relocate_extracted(&tmp, dest, &stem, into_subfolder);
    fs::remove_dir_all(&tmp).ok();
    result
}

// Compress the given entries into `dest_dir`. Runs on a blocking thread so a large tree doesn't
// freeze the webview. The archive format is chosen by `archive_name`'s extension: `.7z` shells out
// to 7-Zip (indeterminate progress), anything else is a pure-Rust zip (streamed byte progress).
// Returns the archive path (may differ from dest_dir/archive_name if a collision forced a rename).
#[tauri::command]
pub async fn compress_entries(
    sources: Vec<String>,
    dest_dir: String,
    archive_name: String,
    level: i64,
    password: Option<String>,
    on_progress: Channel<ArchiveProgress>,
) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut sink = |processed, total| {
            on_progress.send(ArchiveProgress { processed, total }).ok();
        };
        if archive_name.to_lowercase().ends_with(".7z") {
            compress_7z_core(&sources, &dest_dir, &archive_name, level, password.as_deref())
        } else {
            compress_entries_core(
                &sources,
                &dest_dir,
                &archive_name,
                level,
                password.as_deref(),
                &mut sink,
            )
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

// Report whether a zip is password-protected, so the frontend can prompt before extracting.
#[tauri::command]
pub async fn archive_encrypted(archive: String) -> Result<bool, String> {
    tauri::async_runtime::spawn_blocking(move || archive_is_encrypted(&archive))
        .await
        .map_err(|e| e.to_string())?
}

// Extract an archive into `dest_dir`. Blocking thread + progress channel, like copy. `.zip` uses the
// pure-Rust path (streamed byte progress); anything else (`.7z`) shells out to 7-Zip (indeterminate).
// `into_subfolder` picks "Extract to Folder" (wrap in a subfolder) vs "Extract Here" (top-level
// entries loose in dest). Returns the created top-level output paths.
#[tauri::command]
pub async fn extract_archive(
    archive: String,
    dest_dir: String,
    password: Option<String>,
    into_subfolder: bool,
    on_progress: Channel<ArchiveProgress>,
) -> Result<Vec<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut sink = |processed, total| {
            on_progress.send(ArchiveProgress { processed, total }).ok();
        };
        if archive.to_lowercase().ends_with(".zip") {
            extract_archive_core(
                &archive,
                &dest_dir,
                password.as_deref(),
                into_subfolder,
                &mut sink,
            )
        } else {
            extract_7z_core(&archive, &dest_dir, password.as_deref(), into_subfolder)
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    // Level 0 used to fail with "Unsupported compression level" (DEFLATE takes 1..=9); it must
    // store entries uncompressed instead, with or without a password, and round-trip on extract.
    #[test]
    fn level_zero_stores_and_round_trips() {
        let root = std::env::temp_dir().join(format!("sfb_zip_level0_{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        fs::create_dir_all(&root).unwrap();
        let src = root.join("a.txt");
        fs::write(&src, b"hello level zero").unwrap();
        let sources = [src.to_string_lossy().into_owned()];
        let dir = root.to_string_lossy().into_owned();

        for (name, pw) in [("plain.zip", None), ("locked.zip", Some("pw"))] {
            let out = compress_entries_core(&sources, &dir, name, 0, pw, &mut |_, _| {}).unwrap();
            let mut zip = ZipArchive::new(File::open(&out).unwrap()).unwrap();
            assert_eq!(
                zip.by_index_raw(0).unwrap().compression(),
                CompressionMethod::Stored
            );
            let dest = root.join(format!("{}_out", name));
            fs::create_dir_all(&dest).unwrap();
            extract_archive_core(&out, &dest.to_string_lossy(), pw, false, &mut |_, _| {})
                .unwrap();
            assert_eq!(fs::read(dest.join("a.txt")).unwrap(), b"hello level zero");
        }
        fs::remove_dir_all(&root).ok();
    }

    // An app bundle must come out runnable: the executable bit, its symlinks and the original
    // dates survive extraction (they used to become plain 0644 files dated "now").
    #[cfg(unix)]
    #[test]
    fn extract_keeps_modes_symlinks_and_dates() {
        use std::os::unix::fs::PermissionsExt;

        let root = std::env::temp_dir().join(format!("sfb_zip_meta_{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        fs::create_dir_all(&root).unwrap();
        let archive = root.join("bundle.zip");
        let stamp = zip::DateTime::from_date_and_time(2020, 1, 2, 3, 4, 6).unwrap();
        let options = SimpleFileOptions::default().last_modified_time(stamp);

        let mut writer = ZipWriter::new(File::create(&archive).unwrap());
        writer
            .add_directory("Demo.app/Contents/MacOS/", options.unix_permissions(0o755))
            .unwrap();
        writer
            .start_file("Demo.app/Contents/MacOS/demo", options.unix_permissions(0o755))
            .unwrap();
        writer.write_all(b"#!/bin/sh\n").unwrap();
        writer
            .add_symlink("Demo.app/Contents/MacOS/current", "demo", options)
            .unwrap();
        writer.finish().unwrap();

        let dest = root.join("out");
        fs::create_dir_all(&dest).unwrap();
        extract_archive_core(
            &archive.to_string_lossy(),
            &dest.to_string_lossy(),
            None,
            false,
            &mut |_, _| {},
        )
        .unwrap();

        let macos = dest.join("Demo.app/Contents/MacOS");
        let binary = fs::metadata(macos.join("demo")).unwrap();
        assert_eq!(binary.permissions().mode() & 0o777, 0o755);
        let link = macos.join("current");
        assert!(fs::symlink_metadata(&link).unwrap().file_type().is_symlink());
        assert_eq!(fs::read_link(&link).unwrap(), Path::new("demo"));
        let year_2021 = SystemTime::UNIX_EPOCH + Duration::from_secs(1_609_459_200);
        assert!(binary.modified().unwrap() < year_2021);
        assert!(fs::metadata(&macos).unwrap().modified().unwrap() < year_2021);
        fs::remove_dir_all(&root).ok();
    }
}
