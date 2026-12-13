//! macOS system icons for the native interface style: SF Symbols for interface glyphs and the
//! Finder icons for files and folders, rasterized by AppKit to PNG and cached on disk (the frontend
//! loads them through the asset protocol). Symbols are rendered at runtime from the running OS and
//! never bundled with the app (SF Symbols terms). Off macOS every request fails and the frontend
//! keeps its Font Awesome glyphs.

use std::collections::hash_map::DefaultHasher;
use std::hash::{Hash, Hasher};
use std::path::{Path, PathBuf};

use tauri::{AppHandle, Manager};

// Subfolder of the app cache dir holding the rendered PNGs.
const CACHE_SUBDIR: &str = "system-icons";
// Rendered edge clamp (px): enough for a large grid tile at 2x, never a full 1024 icon.
const MIN_SIZE: u32 = 16;
const MAX_SIZE: u32 = 512;

// Key grammar (mirrors SYSTEM_ICON_KEY in shared/constants.ts):
//   symbol:<sf-symbol-name>  an SF Symbol (template glyph, black on transparent)
//   type:<ext-or-uti>        the Finder icon for a file type (e.g. "pdf", "public.folder")
//   path:<absolute-path>     the Finder icon for one item (bundles, special or custom folders)
enum SystemIconKey<'a> {
    Symbol(&'a str),
    Type(&'a str),
    Path(&'a str),
}

fn parse_key(key: &str) -> Result<SystemIconKey<'_>, String> {
    let parsed = if let Some(name) = key.strip_prefix("symbol:") {
        SystemIconKey::Symbol(name)
    } else if let Some(file_type) = key.strip_prefix("type:") {
        SystemIconKey::Type(file_type)
    } else if let Some(path) = key.strip_prefix("path:") {
        if !Path::new(path).is_absolute() {
            return Err("System icon paths must be absolute".to_string());
        }
        SystemIconKey::Path(path)
    } else {
        return Err(format!("Unknown system icon key: {key}"));
    };
    match parsed {
        SystemIconKey::Symbol(value) | SystemIconKey::Type(value) if value.is_empty() => {
            Err("Empty system icon key".to_string())
        }
        other => Ok(other),
    }
}

// Cache file name: key + size, plus the item's mtime for path keys so an updated app bundle or a
// changed custom folder icon renders again.
fn cache_file(cache_dir: &Path, key: &str, parsed: &SystemIconKey<'_>, size: u32) -> PathBuf {
    let mut hasher = DefaultHasher::new();
    key.hash(&mut hasher);
    size.hash(&mut hasher);
    if let SystemIconKey::Path(path) = parsed {
        let modified = std::fs::metadata(path).and_then(|meta| meta.modified()).ok();
        modified.hash(&mut hasher);
    }
    cache_dir.join(format!("{:x}.png", hasher.finish()))
}

// Render (or reuse) the PNG for `key` at `size` px and return its path.
#[tauri::command]
pub async fn get_system_icon(app: AppHandle, key: String, size: u32) -> Result<String, String> {
    let cache_dir = app
        .path()
        .app_cache_dir()
        .map_err(|e| e.to_string())?
        .join(CACHE_SUBDIR);
    tauri::async_runtime::spawn_blocking(move || {
        let parsed = parse_key(&key)?;
        let size = size.clamp(MIN_SIZE, MAX_SIZE);
        let out = cache_file(&cache_dir, &key, &parsed, size);
        if !out.exists() {
            std::fs::create_dir_all(&cache_dir).map_err(|e| e.to_string())?;
            render(&parsed, size, &out)?;
        }
        Ok(out.to_string_lossy().into_owned())
    })
    .await
    .map_err(|e| e.to_string())?
}

// Rasterize via CGImageForProposedRect so AppKit picks the best representation for the size
// (vector symbols render crisp; multi-size icons pick the closest bitmap), keeping the aspect ratio
// (symbols are not square) with the longest edge at `size`.
#[cfg(target_os = "macos")]
#[allow(deprecated)] // iconForFileType: its UTType replacement needs another framework crate.
fn render(key: &SystemIconKey<'_>, size: u32, out: &Path) -> Result<(), String> {
    use objc2::rc::autoreleasepool;
    use objc2::AnyThread;
    use objc2_app_kit::{NSBitmapImageFileType, NSBitmapImageRep, NSImage, NSWorkspace};
    use objc2_foundation::{NSDictionary, NSPoint, NSRect, NSSize, NSString};

    autoreleasepool(|_| {
        let image = match key {
            SystemIconKey::Symbol(name) => {
                NSImage::imageWithSystemSymbolName_accessibilityDescription(
                    &NSString::from_str(name),
                    None,
                )
                .ok_or_else(|| format!("Unknown SF Symbol: {name}"))?
            }
            SystemIconKey::Type(file_type) => {
                NSWorkspace::sharedWorkspace().iconForFileType(&NSString::from_str(file_type))
            }
            SystemIconKey::Path(path) => {
                NSWorkspace::sharedWorkspace().iconForFile(&NSString::from_str(path))
            }
        };

        let natural = image.size();
        let longest = natural.width.max(natural.height);
        if longest <= 0.0 {
            return Err("System icon has no size".to_string());
        }
        let scale = f64::from(size) / longest;
        let mut rect = NSRect::new(
            NSPoint::new(0.0, 0.0),
            NSSize::new(natural.width * scale, natural.height * scale),
        );
        // SAFETY: `rect` is a live local the call may adjust in place; no context or hints.
        let cg_image = unsafe { image.CGImageForProposedRect_context_hints(&mut rect, None, None) }
            .ok_or_else(|| "Could not rasterize the system icon".to_string())?;
        let rep = NSBitmapImageRep::initWithCGImage(NSBitmapImageRep::alloc(), &cg_image);
        // SAFETY: an empty properties dictionary is valid for PNG encoding.
        let png = unsafe {
            rep.representationUsingType_properties(NSBitmapImageFileType::PNG, &NSDictionary::new())
        }
        .ok_or_else(|| "Could not encode the system icon".to_string())?;
        if png.writeToFile_atomically(&NSString::from_str(&out.to_string_lossy()), true) {
            Ok(())
        } else {
            Err("Could not write the system icon".to_string())
        }
    })
}

#[cfg(not(target_os = "macos"))]
fn render(_key: &SystemIconKey<'_>, _size: u32, _out: &Path) -> Result<(), String> {
    Err("System icons are only available on macOS".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_known_prefixes() {
        assert!(matches!(parse_key("symbol:folder"), Ok(SystemIconKey::Symbol("folder"))));
        assert!(matches!(parse_key("type:pdf"), Ok(SystemIconKey::Type("pdf"))));
        assert!(matches!(parse_key("path:/Applications"), Ok(SystemIconKey::Path("/Applications"))));
    }

    #[test]
    fn rejects_bad_keys() {
        assert!(parse_key("symbol:").is_err());
        assert!(parse_key("path:relative/dir").is_err());
        assert!(parse_key("other:x").is_err());
    }

    #[test]
    fn cache_name_depends_on_size() {
        let dir = Path::new("/tmp");
        let key = parse_key("type:pdf").unwrap();
        assert_ne!(cache_file(dir, "type:pdf", &key, 32), cache_file(dir, "type:pdf", &key, 64));
    }
}
