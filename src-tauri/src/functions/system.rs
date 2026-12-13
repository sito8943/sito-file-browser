use std::process::Command;

// Deep link to the Full Disk Access pane in macOS System Settings.
#[cfg(target_os = "macos")]
const FULL_DISK_ACCESS_URL: &str =
    "x-apple.systempreferences:com.apple.preference.security?Privacy_AllFiles";

// Deep link to the Storage pane in macOS System Settings (General › Storage).
#[cfg(target_os = "macos")]
const STORAGE_SETTINGS_URL: &str = "x-apple.systempreferences:com.apple.settings.Storage";

// Open the OS privacy settings where the user can grant the app permission to read protected
// folders (like the Trash). macOS only; other platforms don't gate the Trash this way.
#[tauri::command]
pub fn open_full_disk_access_settings() -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        Command::new("/usr/bin/open")
            .arg(FULL_DISK_ACCESS_URL)
            .spawn()
            .map(|_| ())
            .map_err(|error| error.to_string())
    }

    #[cfg(not(target_os = "macos"))]
    {
        let _ = Command::new("true");
        Ok(())
    }
}

// Open the OS Storage settings so the user sees a disk-usage breakdown maintained by the system
// (macOS: System Settings › General › Storage). We defer to the OS rather than computing our own
// breakdown. macOS only; other platforms have no equivalent single pane, so it's a no-op.
#[tauri::command]
pub fn open_storage_settings() -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        Command::new("/usr/bin/open")
            .arg(STORAGE_SETTINGS_URL)
            .spawn()
            .map(|_| ())
            .map_err(|error| error.to_string())
    }

    #[cfg(not(target_os = "macos"))]
    {
        let _ = Command::new("true");
        Ok(())
    }
}

// Candidate system-monitor launchers on Linux, tried in order until one spawns. Desktops ship
// different tools (GNOME, KDE Plasma old/new, XFCE, LXQt), so we probe the common ones.
#[cfg(all(unix, not(target_os = "macos")))]
const LINUX_MONITORS: &[&str] = &[
    "gnome-system-monitor",
    "plasma-systemmonitor",
    "ksysguard",
    "xfce4-taskmanager",
    "mate-system-monitor",
    "lxqt-taskmanager",
];

// Open the OS's resource monitor: Activity Monitor (macOS), Task Manager (Windows), or the
// desktop's system monitor (Linux). Backs clicking the CPU/RAM readout in the status bar. Runs off
// the UI thread since it spawns a process.
#[tauri::command]
pub async fn open_system_monitor() -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        #[cfg(target_os = "macos")]
        {
            Command::new("/usr/bin/open")
                .args(["-a", "Activity Monitor"])
                .spawn()
                .map(|_| ())
                .map_err(|error| error.to_string())
        }

        #[cfg(target_os = "windows")]
        {
            Command::new("taskmgr")
                .spawn()
                .map(|_| ())
                .map_err(|error| error.to_string())
        }

        #[cfg(all(unix, not(target_os = "macos")))]
        {
            for monitor in LINUX_MONITORS {
                if Command::new(monitor).spawn().is_ok() {
                    return Ok(());
                }
            }
            Err("No system monitor found".to_string())
        }

        #[cfg(not(any(target_os = "macos", target_os = "windows", unix)))]
        {
            Err("Opening the system monitor is not supported on this platform".to_string())
        }
    })
    .await
    .map_err(|error| error.to_string())?
}

// Sidebar row size names shared with the frontend (data-sidebar-size, see useSidebarSize).
#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
const SIDEBAR_SIZE_SMALL: &str = "small";
const SIDEBAR_SIZE_MEDIUM: &str = "medium";
#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
const SIDEBAR_SIZE_LARGE: &str = "large";

// macOS stores System Settings › Appearance › Sidebar icon size in the global defaults domain:
// 1 small, 2 medium, 3 large. Unset means medium (the system default).
#[cfg(target_os = "macos")]
const SIDEBAR_SIZE_DEFAULTS_KEY: &str = "NSTableViewDefaultSizeMode";

#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
fn sidebar_size_from_mode(mode: &str) -> &'static str {
    match mode.trim() {
        "1" => SIDEBAR_SIZE_SMALL,
        "3" => SIDEBAR_SIZE_LARGE,
        _ => SIDEBAR_SIZE_MEDIUM,
    }
}

#[cfg(target_os = "macos")]
fn read_sidebar_size() -> &'static str {
    Command::new("/usr/bin/defaults")
        .args(["read", "-g", SIDEBAR_SIZE_DEFAULTS_KEY])
        .output()
        .ok()
        .filter(|output| output.status.success())
        .map(|output| sidebar_size_from_mode(&String::from_utf8_lossy(&output.stdout)))
        .unwrap_or(SIDEBAR_SIZE_MEDIUM)
}

#[cfg(not(target_os = "macos"))]
fn read_sidebar_size() -> &'static str {
    SIDEBAR_SIZE_MEDIUM
}

// The user's macOS sidebar size ("small" | "medium" | "large"), so the native style sizes sidebar
// rows like Finder (HIG: sidebar row height, text and glyph follow that setting). Always "medium"
// off macOS. Runs off the UI thread since it spawns `defaults`.
#[tauri::command]
pub async fn get_sidebar_size() -> String {
    tauri::async_runtime::spawn_blocking(read_sidebar_size)
        .await
        .unwrap_or(SIDEBAR_SIZE_MEDIUM)
        .to_string()
}

// Whether macOS Accessibility › Display › Reduce transparency is on. WebKit doesn't expose it to
// CSS reliably, so the frontend asks (see useReduceTransparency) and swaps blur and translucent
// surfaces for solid ones. Sync command: runs on the main thread, where AppKit expects it.
#[tauri::command]
pub fn get_reduce_transparency() -> bool {
    reduce_transparency()
}

#[cfg(target_os = "macos")]
#[allow(unused_unsafe)] // Whether objc2 marks this getter unsafe varies between versions.
fn reduce_transparency() -> bool {
    use objc2_app_kit::NSWorkspace;
    unsafe {
        NSWorkspace::sharedWorkspace().accessibilityDisplayShouldReduceTransparency()
    }
}

#[cfg(not(target_os = "macos"))]
fn reduce_transparency() -> bool {
    false
}

#[cfg(test)]
mod sidebar_size_tests {
    use super::*;

    #[test]
    fn maps_defaults_modes() {
        assert_eq!(sidebar_size_from_mode("1\n"), SIDEBAR_SIZE_SMALL);
        assert_eq!(sidebar_size_from_mode("2\n"), SIDEBAR_SIZE_MEDIUM);
        assert_eq!(sidebar_size_from_mode("3"), SIDEBAR_SIZE_LARGE);
        assert_eq!(sidebar_size_from_mode(""), SIDEBAR_SIZE_MEDIUM);
    }
}
