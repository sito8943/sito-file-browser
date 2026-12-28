use super::super::test_dir::{child_count, TestDir};
use super::*;
use std::os::unix::fs::{symlink, PermissionsExt};
use std::time::{Duration, SystemTime};

type CopyTree = fn(&Path, &Path, &mut Reporter<'_>) -> Result<(), CopyError>;

// Every tree copy this platform can run: the one the app uses, and the portable one.
const ENGINES: [CopyTree; 2] = [copy_tree, portable::copy_tree];

fn copy(source: &Path, dest_dir: &Path) -> Result<PathBuf, String> {
    copy_item(
        source,
        dest_dir,
        source.file_name().unwrap(),
        &ConflictPolicy::KeepBoth,
        &mut |_, _| {},
        &CancelFlag::default(),
    )
    .map(|placed| placed.dest)
}

fn run_engine(engine: CopyTree, source: &Path, dest: &Path) {
    let cancel = CancelFlag::default();
    engine(
        source,
        dest,
        &mut Reporter::start(0, &mut |_, _| {}, &cancel),
    )
    .unwrap();
}

fn set_mode(path: &Path, mode: u32) {
    fs::set_permissions(path, fs::Permissions::from_mode(mode)).unwrap();
}

fn mode(path: &Path) -> u32 {
    fs::symlink_metadata(path).unwrap().permissions().mode() & 0o777
}

#[test]
fn links_stay_links() {
    let root = TestDir::new("copy_links");
    let folder = root.dir("folder");
    root.dir("folder/real");
    root.file("folder/real/a.txt");
    symlink("real", folder.join("valid")).unwrap();
    symlink("missing", folder.join("broken")).unwrap();
    symlink("..", folder.join("real/loop")).unwrap();

    for (index, engine) in ENGINES.iter().enumerate() {
        let dest = root.0.join(format!("dest{index}"));
        run_engine(*engine, &folder, &dest);

        for (link, target) in [
            ("valid", "real"),
            ("broken", "missing"),
            ("real/loop", ".."),
        ] {
            assert_eq!(fs::read_link(dest.join(link)).unwrap(), Path::new(target));
        }
        assert_eq!(fs::read(dest.join("real/a.txt")).unwrap(), b"content");
    }
}

#[test]
fn a_link_alone_is_copied_as_a_link() {
    let root = TestDir::new("copy_one_link");
    let dest_dir = root.dir("dest");
    root.dir("folder");
    for (name, target) in [("valid", "folder"), ("broken", "missing")] {
        let link = root.0.join(name);
        symlink(target, &link).unwrap();
        let dest = copy(&link, &dest_dir).unwrap();
        assert_eq!(fs::read_link(dest).unwrap(), Path::new(target));
    }
}

#[test]
fn folders_keep_dates_and_permissions() {
    let root = TestDir::new("copy_metadata");
    let folder = root.dir("folder");
    let inner = root.dir("folder/inner");
    root.file("folder/inner/a.txt");
    // copyfile creates links after it has finished their folder.
    for path in [&inner, &folder] {
        symlink("missing", path.join("link")).unwrap();
    }
    let date = SystemTime::UNIX_EPOCH + Duration::from_secs(1_000_000_000);
    for path in [&inner, &folder] {
        fs::File::open(path).unwrap().set_modified(date).unwrap();
    }

    for permissions in [0o750, 0o555] {
        for path in [&inner, &folder] {
            set_mode(path, permissions);
        }
        for (index, engine) in ENGINES.iter().enumerate() {
            let dest = root.0.join(format!("dest{index}_{permissions:o}"));
            run_engine(*engine, &folder, &dest);
            for path in [dest.join("inner"), dest.clone()] {
                assert_eq!(fs::metadata(&path).unwrap().modified().unwrap(), date);
                assert_eq!(mode(&path), permissions);
                assert!(path.join("link").is_symlink());
            }
            unlock_tree(&dest);
        }
    }
    unlock_tree(&folder);
}

#[test]
fn a_failed_copy_leaves_nothing_behind() {
    let root = TestDir::new("copy_fails");
    let folder = root.dir("folder");
    // A finished read-only folder is part of what has to be cleaned up.
    let read_only = root.dir("folder/a");
    root.file("folder/a/a.txt");
    let secret = root.file("folder/z.txt");
    set_mode(&read_only, 0o555);
    set_mode(&secret, 0o000);
    let dest_dir = root.dir("dest");

    let error = copy(&folder, &dest_dir).unwrap_err();
    assert!(error.contains("z.txt"), "{error}");
    assert_eq!(child_count(&dest_dir), 0);
    assert!(secret.exists());
    unlock_tree(&folder);
}

#[test]
fn pipes_are_refused_instead_of_waited_for() {
    let root = TestDir::new("copy_pipe");
    let folder = root.dir("folder");
    let pipe = folder.join("pipe");
    let created = std::process::Command::new("mkfifo").arg(&pipe).status();
    assert!(created.unwrap().success());
    let dest_dir = root.dir("dest");

    for source in [&folder, &pipe] {
        let error = copy(source, &dest_dir).unwrap_err();
        assert!(error.contains(SPECIAL_FILE_ERROR), "{error}");
    }
    assert_eq!(child_count(&dest_dir), 0);
}

#[test]
fn progress_grows_up_to_the_total() {
    let root = TestDir::new("copy_progress");
    let folder = root.dir("folder");
    for name in ["folder/a", "folder/b", "folder/c", "folder/d"] {
        root.file(name);
    }
    symlink("a", folder.join("link")).unwrap();
    let dest_dir = root.dir("dest");

    let mut seen = Vec::new();
    copy_item(
        &folder,
        &dest_dir,
        OsStr::new("folder"),
        &ConflictPolicy::KeepBoth,
        &mut |done, total| seen.push((done, total)),
        &CancelFlag::default(),
    )
    .unwrap();
    assert_eq!(seen.first(), Some(&(0, 28)));
    assert_eq!(seen.last(), Some(&(28, 28)));
    assert!(
        seen.windows(2).all(|pair| pair[0].0 <= pair[1].0),
        "{seen:?}"
    );
    assert!(seen.len() > 3, "{seen:?}");
}

#[test]
fn cancel_leaves_nothing_behind() {
    let root = TestDir::new("copy_cancel");
    let folder = root.dir("folder");
    for index in 0..20 {
        root.file(&format!("folder/{index}"));
    }
    let dest_dir = root.dir("dest");

    // At the start, halfway, and with the last byte copied but the copy not in place yet.
    for stop_at in [0, 70, 140] {
        let cancel = CancelFlag::default();
        let mut last = 0;
        let result = copy_item(
            &folder,
            &dest_dir,
            OsStr::new("folder"),
            &ConflictPolicy::KeepBoth,
            &mut |done, _| {
                last = done;
                if done >= stop_at {
                    cancel.cancel();
                }
            },
            &cancel,
        );
        assert_eq!(result, Err(TRANSFER_CANCELLED.to_string()));
        assert!(last < stop_at + 14, "went on until {last}");
        assert_eq!(child_count(&dest_dir), 0);
    }
    assert_eq!(child_count(&folder), 20);

    for engine in ENGINES {
        let cancel = CancelFlag::default();
        cancel.cancel();
        let dest = dest_dir.join("cancelled");
        let mut sink = |_, _| {};
        assert!(engine(&folder, &dest, &mut Reporter::start(0, &mut sink, &cancel)).is_err());
        assert!(!dest.join("0").exists());
    }
}

// On one APFS volume a file is cloned at once, so this needs a folder on another volume:
// SFB_TEST_VOLUME=/Volumes/X cargo test ... -- --ignored cancel_stops_inside_a_big_file
#[test]
#[ignore = "needs SFB_TEST_VOLUME, a folder on another volume"]
fn cancel_stops_inside_a_big_file() {
    let volume = PathBuf::from(std::env::var("SFB_TEST_VOLUME").unwrap());
    let root = TestDir::new("copy_cancel_big");
    let file = root.0.join("big");
    let total = 64 << 20;
    fs::write(&file, vec![7u8; total as usize]).unwrap();
    let before = child_count(&volume);

    let cancel = CancelFlag::default();
    let mut last = 0;
    let result = copy_item(
        &file,
        &volume,
        OsStr::new("big"),
        &ConflictPolicy::KeepBoth,
        &mut |done, _| {
            last = done;
            if done > 0 {
                cancel.cancel();
            }
        },
        &cancel,
    );
    assert_eq!(result, Err(TRANSFER_CANCELLED.to_string()));
    assert!(last < total / 2, "went on until {last}");
    assert_eq!(child_count(&volume), before);
    assert!(file.exists());
}

#[cfg(target_os = "macos")]
mod macos_only {
    use super::*;
    use std::process::Command;

    fn run(program: &str, args: &[&str], path: &Path) -> String {
        let output = Command::new(program).args(args).arg(path).output().unwrap();
        assert!(output.status.success(), "{program}: {output:?}");
        String::from_utf8_lossy(&output.stdout).into_owned()
    }

    #[test]
    fn folders_keep_extended_attributes() {
        let root = TestDir::new("copy_xattr");
        let folder = root.dir("folder");
        run("xattr", &["-w", "com.sito.test", "red"], &folder);

        let dest = copy(&folder, &root.dir("dest")).unwrap();
        let value = run("xattr", &["-p", "com.sito.test"], &dest);
        assert_eq!(value.trim(), "red");
    }

    #[test]
    fn locked_files_stay_locked() {
        let root = TestDir::new("copy_locked");
        let file = root.file("a.txt");
        run("chflags", &["uchg"], &file);

        let dest = copy(&file, &root.dir("dest")).unwrap();
        assert_eq!(dest.file_name(), file.file_name());
        for path in [&dest, &file] {
            assert!(run("ls", &["-lO"], path).contains("uchg"));
            unlock(path);
        }
    }

    #[test]
    fn protected_folders_are_filled_and_stay_protected() {
        let root = TestDir::new("copy_protected");
        let folder = root.dir("folder");
        for name in ["locked", "denied", "read_only"] {
            root.dir(&format!("folder/{name}/inner"));
            root.file(&format!("folder/{name}/inner/a.txt"));
            symlink("inner", folder.join(name).join("link")).unwrap();
        }
        run("chflags", &["uchg"], &folder.join("locked"));
        run(
            "chmod",
            &["+a", "group:everyone deny add_file,add_subdirectory"],
            &folder.join("denied"),
        );
        run("chmod", &["555"], &folder.join("read_only"));

        let dest = copy(&folder, &root.dir("dest")).unwrap();
        for path in [&dest, &folder] {
            for name in ["locked", "denied", "read_only"] {
                assert!(path.join(name).join("inner/a.txt").is_file());
                assert!(path.join(name).join("link").is_symlink());
            }
            assert!(run("ls", &["-ldO"], &path.join("locked")).contains("uchg"));
            assert!(run("ls", &["-lde"], &path.join("denied")).contains("deny add_file"));
            assert_eq!(mode(&path.join("read_only")), 0o555);
            unlock_tree(path);
        }
    }

    // The rule macOS puts on ~/Documents and the other home folders.
    #[test]
    fn deny_delete_rule_is_kept() {
        let root = TestDir::new("copy_acl");
        let folder = root.dir("folder");
        run("chmod", &["+a", "group:everyone deny delete"], &folder);

        let dest = copy(&folder, &root.dir("dest")).unwrap();
        for path in [&dest, &folder] {
            assert!(run("ls", &["-lde"], path).contains("deny delete"));
            unlock(path);
        }
    }
}
