//! System icons for the native interface styles, rasterized to PNG and cached on disk (the frontend
//! loads them through the asset protocol). macOS: SF Symbols for interface glyphs and the Finder
//! icons for files and folders, rendered by AppKit; symbols are rendered at runtime from the running
//! OS and never bundled with the app (SF Symbols terms). Windows: the shell icons for files and
//! folders (the system image list File Explorer draws from); interface glyphs come from the Segoe
//! Fluent Icons font in the frontend instead. Elsewhere every request fails and the frontend keeps
//! its Font Awesome glyphs.

use std::collections::hash_map::DefaultHasher;
use std::hash::{Hash, Hasher};
use std::path::{Path, PathBuf};

use tauri::{AppHandle, Manager};

// Subfolder of the app cache dir holding the rendered PNGs.
const CACHE_SUBDIR: &str = "system-icons";
// Rendered edge clamp (px): enough for a large grid tile at 2x, never a full 1024 icon.
const MIN_SIZE: u32 = 16;
const MAX_SIZE: u32 = 512;

// Uniform types the frontend sends for the generic folder and document icons
// (SYSTEM_ICON_FOLDER_TYPE / SYSTEM_ICON_DOCUMENT_TYPE); Windows maps them to its own generic icons.
#[cfg_attr(not(target_os = "windows"), allow(dead_code))]
const FOLDER_TYPE: &str = "public.folder";
#[cfg_attr(not(target_os = "windows"), allow(dead_code))]
const DOCUMENT_TYPE: &str = "public.data";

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

// Windows: the shell's icon for the item or type, taken from the system image list at the largest
// size that covers `size` (48px extra-large, else the 256px jumbo list), as File Explorer does. The
// icon's colour bitmap is read back as 32-bit BGRA and written as PNG. Symbols have no Windows
// renderer (the frontend uses the Fluent icon font).
#[cfg(target_os = "windows")]
fn render(key: &SystemIconKey<'_>, size: u32, out: &Path) -> Result<(), String> {
    use windows::core::HSTRING;
    use windows::Win32::Storage::FileSystem::{
        FILE_ATTRIBUTE_DIRECTORY, FILE_ATTRIBUTE_NORMAL, FILE_FLAGS_AND_ATTRIBUTES,
    };
    use windows::Win32::System::Com::{CoInitializeEx, CoUninitialize, COINIT_APARTMENTTHREADED};
    use windows::Win32::UI::Shell::{
        SHGetFileInfoW, SHFILEINFOW, SHGFI_SYSICONINDEX, SHGFI_USEFILEATTRIBUTES, SHIL_EXTRALARGE,
        SHIL_JUMBO,
    };

    // Types don't exist on disk: the shell resolves them from a made-up name and attributes.
    let (target, attributes, flags) = match key {
        SystemIconKey::Symbol(name) => {
            return Err(format!("SF Symbols are only available on macOS: {name}"))
        }
        SystemIconKey::Type(kind) if *kind == FOLDER_TYPE => (
            "folder".to_string(),
            FILE_ATTRIBUTE_DIRECTORY,
            SHGFI_SYSICONINDEX | SHGFI_USEFILEATTRIBUTES,
        ),
        SystemIconKey::Type(kind) if *kind == DOCUMENT_TYPE => (
            "file".to_string(),
            FILE_ATTRIBUTE_NORMAL,
            SHGFI_SYSICONINDEX | SHGFI_USEFILEATTRIBUTES,
        ),
        SystemIconKey::Type(ext) => (
            format!("file.{ext}"),
            FILE_ATTRIBUTE_NORMAL,
            SHGFI_SYSICONINDEX | SHGFI_USEFILEATTRIBUTES,
        ),
        SystemIconKey::Path(path) => (
            path.to_string(),
            FILE_FLAGS_AND_ATTRIBUTES(0),
            SHGFI_SYSICONINDEX,
        ),
    };

    // The shell needs COM on this (blocking-pool) thread. Balanced per call; a thread already in
    // another apartment mode keeps it (the call still works there) and isn't uninitialized.
    // SAFETY: plain COM initialization with no reserved pointer.
    let com = unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED) }.is_ok();
    let result = (|| {
        let mut info = SHFILEINFOW::default();
        let name = HSTRING::from(target.as_str());
        // SAFETY: `info` is a live, correctly sized out-parameter for this call.
        let found = unsafe {
            SHGetFileInfoW(
                &name,
                attributes,
                Some(&mut info as *mut SHFILEINFOW),
                std::mem::size_of::<SHFILEINFOW>() as u32,
                flags,
            )
        };
        if found == 0 {
            return Err(format!("No shell icon for {target}"));
        }

        let (mut width, mut height, mut pixels) = if size > WINDOWS_EXTRALARGE_EDGE {
            image_list_icon(SHIL_JUMBO as i32, info.iIcon)?
        } else {
            image_list_icon(SHIL_EXTRALARGE as i32, info.iIcon)?
        };
        // Types with no large artwork come back as their 48px icon in the corner of a 256px canvas;
        // the 48px one then reads better than a mostly empty square.
        if width > WINDOWS_EXTRALARGE_EDGE
            && only_in_corner(&pixels, width, height, WINDOWS_EXTRALARGE_EDGE)
        {
            (width, height, pixels) = image_list_icon(SHIL_EXTRALARGE as i32, info.iIcon)?;
        }
        write_png(width, height, pixels, out)
    })();
    if com {
        // SAFETY: balances the successful CoInitializeEx above on the same thread.
        unsafe { CoUninitialize() };
    }
    result
}

// Edge of the shell's extra-large image list (SHIL_EXTRALARGE).
#[cfg(target_os = "windows")]
const WINDOWS_EXTRALARGE_EDGE: u32 = 48;

// The icon at `index` in system image list `list`, as straight-alpha BGRA rows (top-down).
#[cfg(target_os = "windows")]
fn image_list_icon(list: i32, index: i32) -> Result<(u32, u32, Vec<u8>), String> {
    use windows::Win32::UI::Controls::{IImageList, ILD_TRANSPARENT};
    use windows::Win32::UI::Shell::SHGetImageList;
    use windows::Win32::UI::WindowsAndMessaging::DestroyIcon;

    // SAFETY: COM is initialized by the caller; the icon is destroyed once read back.
    unsafe {
        let images: IImageList = SHGetImageList(list).map_err(|e| e.to_string())?;
        let icon = images
            .GetIcon(index, ILD_TRANSPARENT.0)
            .map_err(|e| e.to_string())?;
        let pixels = icon_pixels(icon);
        let _ = DestroyIcon(icon);
        pixels
    }
}

// Read an HICON back as BGRA. Icons without an alpha channel (old 24-bit artwork) carry their
// transparency in the AND mask instead, which is folded into the alpha.
#[cfg(target_os = "windows")]
unsafe fn icon_pixels(
    icon: windows::Win32::UI::WindowsAndMessaging::HICON,
) -> Result<(u32, u32, Vec<u8>), String> {
    use windows::Win32::Graphics::Gdi::DeleteObject;
    use windows::Win32::UI::WindowsAndMessaging::{GetIconInfo, ICONINFO};

    let mut info = ICONINFO::default();
    GetIconInfo(icon, &mut info).map_err(|e| e.to_string())?;
    let result = bitmap_pixels(info.hbmColor).and_then(|(width, height, mut pixels)| {
        if pixels.chunks_exact(4).all(|pixel| pixel[3] == 0) {
            let (_, _, mask) = bitmap_pixels(info.hbmMask)?;
            for (pixel, bit) in pixels.chunks_exact_mut(4).zip(mask.chunks_exact(4)) {
                pixel[3] = if bit[0] == 0 { u8::MAX } else { 0 };
            }
        }
        Ok((width, height, pixels))
    });
    if !info.hbmColor.is_invalid() {
        let _ = DeleteObject(info.hbmColor.into());
    }
    if !info.hbmMask.is_invalid() {
        let _ = DeleteObject(info.hbmMask.into());
    }
    result
}

// A device-dependent bitmap read back as 32-bit top-down BGRA.
#[cfg(target_os = "windows")]
unsafe fn bitmap_pixels(
    bitmap: windows::Win32::Graphics::Gdi::HBITMAP,
) -> Result<(u32, u32, Vec<u8>), String> {
    use std::ffi::c_void;
    use windows::Win32::Graphics::Gdi::{
        CreateCompatibleDC, DeleteDC, GetDIBits, GetObjectW, BITMAP, BITMAPINFO,
        BITMAPINFOHEADER, BI_RGB, DIB_RGB_COLORS,
    };

    if bitmap.is_invalid() {
        return Err("The icon has no bitmap".to_string());
    }
    let mut header = BITMAP::default();
    let read = GetObjectW(
        bitmap.into(),
        std::mem::size_of::<BITMAP>() as i32,
        Some(&mut header as *mut BITMAP as *mut c_void),
    );
    if read == 0 || header.bmWidth <= 0 || header.bmHeight <= 0 {
        return Err("Could not read the icon bitmap".to_string());
    }
    let (width, height) = (header.bmWidth, header.bmHeight);
    let mut format = BITMAPINFO {
        bmiHeader: BITMAPINFOHEADER {
            biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
            biWidth: width,
            // Negative height: rows top-down, as PNG wants them.
            biHeight: -height,
            biPlanes: 1,
            biBitCount: 32,
            biCompression: BI_RGB.0,
            ..Default::default()
        },
        ..Default::default()
    };
    let mut pixels = vec![0u8; width as usize * height as usize * 4];
    let dc = CreateCompatibleDC(None);
    let lines = GetDIBits(
        dc,
        bitmap,
        0,
        height as u32,
        Some(pixels.as_mut_ptr() as *mut c_void),
        &mut format,
        DIB_RGB_COLORS,
    );
    let _ = DeleteDC(dc);
    if lines == 0 {
        return Err("Could not read the icon pixels".to_string());
    }
    Ok((width as u32, height as u32, pixels))
}

// Whether every visible pixel lies in the top-left `edge`×`edge` corner (BGRA rows).
#[cfg_attr(not(target_os = "windows"), allow(dead_code))]
fn only_in_corner(pixels: &[u8], width: u32, height: u32, edge: u32) -> bool {
    (0..height).all(|y| {
        (0..width).all(|x| {
            (x < edge && y < edge) || pixels[((y * width + x) * 4 + 3) as usize] == 0
        })
    })
}

// Straight-alpha BGRA → premultiplied RGBA (tiny-skia's layout) → PNG at `out`.
#[cfg_attr(not(target_os = "windows"), allow(dead_code))]
fn write_png(width: u32, height: u32, mut pixels: Vec<u8>, out: &Path) -> Result<(), String> {
    use resvg::tiny_skia::{IntSize, Pixmap};

    for pixel in pixels.chunks_exact_mut(4) {
        pixel.swap(0, 2);
        let alpha = u16::from(pixel[3]);
        for channel in &mut pixel[..3] {
            *channel = ((u16::from(*channel) * alpha + 127) / 255) as u8;
        }
    }
    let size = IntSize::from_wh(width, height).ok_or("The system icon has no size")?;
    let pixmap = Pixmap::from_vec(pixels, size).ok_or("Could not build the system icon")?;
    pixmap.save_png(out).map_err(|e| e.to_string())
}

#[cfg(not(any(target_os = "macos", target_os = "windows")))]
fn render(_key: &SystemIconKey<'_>, _size: u32, _out: &Path) -> Result<(), String> {
    Err("System icons are only available on macOS and Windows".to_string())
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
    fn detects_icons_drawn_in_the_corner() {
        // 4×4 canvas, one opaque pixel at (1, 1): inside a 2px corner, outside a 1px one.
        let mut pixels = vec![0u8; 4 * 4 * 4];
        pixels[(4 + 1) * 4 + 3] = 255;
        assert!(only_in_corner(&pixels, 4, 4, 2));
        assert!(!only_in_corner(&pixels, 4, 4, 1));
    }

    #[test]
    fn cache_name_depends_on_size() {
        let dir = Path::new("/tmp");
        let key = parse_key("type:pdf").unwrap();
        assert_ne!(cache_file(dir, "type:pdf", &key, 32), cache_file(dir, "type:pdf", &key, 64));
    }
}
