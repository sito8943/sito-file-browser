use std::os::unix::fs::symlink;

use super::super::fs::{copy_entry_core, move_entry_core};
use super::super::test_dir::{child_count, TestDir};
use super::super::transfers::{CancelFlag, TransferOutcome, TRANSFER_CANCELLED};
use super::*;

type Transfer = fn(
    &str,
    &str,
    &ConflictPolicy<'_>,
    &mut dyn FnMut(u64, u64),
    &CancelFlag,
) -> Result<TransferOutcome, String>;

const TRANSFERS: [(&str, Transfer); 2] = [("copy", copy_entry_core), ("move", move_entry_core)];

// "from" holds the source, "to" the existing item, and "trash" plays the Trash.
struct Case {
    root: TestDir,
    from: PathBuf,
    to: PathBuf,
    trash: PathBuf,
}

impl Case {
    fn new(name: &str) -> Self {
        let root = TestDir::new(name);
        let (from, to, trash) = (root.dir("from"), root.dir("to"), root.dir("trash"));
        Case {
            root,
            from,
            to,
            trash,
        }
    }

    // Like the real one, it renames an item whose name is already in the Trash.
    fn trash_item(&self, path: &Path) -> Result<Option<PathBuf>, String> {
        let dest = unique_dest(&self.trash, path.file_name().unwrap());
        fs::rename(path, &dest).map_err(|e| e.to_string())?;
        Ok(Some(dest))
    }

    fn replace(&self, transfer: Transfer, source: &Path) -> Result<TransferOutcome, String> {
        run(
            transfer,
            source,
            &self.to,
            &ConflictPolicy::Replace(&|path| self.trash_item(path)),
        )
    }
}

fn run(
    transfer: Transfer,
    source: &Path,
    dest_dir: &Path,
    policy: &ConflictPolicy<'_>,
) -> Result<TransferOutcome, String> {
    transfer(
        source.to_str().unwrap(),
        dest_dir.to_str().unwrap(),
        policy,
        &mut |_, _| {},
        &CancelFlag::default(),
    )
}

#[derive(Clone, Copy, Debug)]
enum Kind {
    File,
    Folder,
    Link,
    BrokenLink,
}

const KINDS: [Kind; 4] = [Kind::File, Kind::Folder, Kind::Link, Kind::BrokenLink];

// `mark` tells the new item from the old one.
fn create(kind: Kind, path: &Path, mark: &str) {
    match kind {
        Kind::File => fs::write(path, mark).unwrap(),
        Kind::Folder => {
            fs::create_dir(path).unwrap();
            fs::write(path.join(mark), mark).unwrap();
        }
        Kind::Link => {
            let target = path.with_file_name(format!("{mark}-target"));
            fs::write(&target, mark).unwrap();
            symlink(&target, path).unwrap();
        }
        Kind::BrokenLink => symlink(format!("{mark}-missing"), path).unwrap(),
    }
}

fn is_marked(kind: Kind, path: &Path, mark: &str) -> bool {
    match kind {
        Kind::File => fs::read_to_string(path).is_ok_and(|text| text == mark),
        Kind::Folder => path.join(mark).is_file() && child_count(path) == 1,
        Kind::Link | Kind::BrokenLink => fs::read_link(path)
            .is_ok_and(|target| target.to_string_lossy().contains(&format!("{mark}-"))),
    }
}

#[test]
fn replace_trashes_the_old_item_whatever_both_are() {
    for (label, transfer) in TRANSFERS {
        for new in KINDS {
            for old in KINDS {
                let case = Case::new("replace_kinds");
                // Same name already in the Trash: the real path is reported, not a guess.
                case.root.file("trash/x");
                let source = case.from.join("x");
                create(new, &source, "new");
                create(old, &case.to.join("x"), "old");

                let outcome = case.replace(transfer, &source).unwrap();
                let context = format!("{label} {new:?} over {old:?}");
                assert_eq!(Path::new(&outcome.dest), case.to.join("x"), "{context}");
                assert!(is_marked(new, &case.to.join("x"), "new"), "{context}");
                let in_trash = outcome.replaced_in_trash.unwrap();
                assert_ne!(Path::new(&in_trash), case.trash.join("x"), "{context}");
                assert!(is_marked(old, Path::new(&in_trash), "old"), "{context}");
                assert_eq!(name_is_taken(&source), label == "copy", "{context}");
            }
        }
    }
}

#[test]
fn keep_both_and_fail_leave_the_existing_item() {
    for (label, transfer) in TRANSFERS {
        let case = Case::new("keep_or_fail");
        let source = case.root.file("from/a.txt");
        fs::write(case.to.join("a.txt"), "old").unwrap();

        let error = run(transfer, &source, &case.to, &ConflictPolicy::Fail).unwrap_err();
        assert_eq!(error, NAME_TAKEN, "{label}");
        assert_eq!(child_count(&case.to), 1, "{label}");
        assert!(source.is_file(), "{label}");

        let outcome = run(transfer, &source, &case.to, &ConflictPolicy::KeepBoth).unwrap();
        assert_eq!(Path::new(&outcome.dest), case.to.join("a copy.txt"));
        assert_eq!(outcome.replaced_in_trash, None);
        assert!(is_marked(Kind::File, &case.to.join("a.txt"), "old"));
    }
}

#[test]
fn every_choice_uses_a_free_name_as_it_is() {
    for (_, transfer) in TRANSFERS {
        let case = Case::new("free_name");
        for (name, choice) in [
            ("a", OnConflict::KeepBoth),
            ("b", OnConflict::Replace),
            ("c", OnConflict::Fail),
        ] {
            let source = case.root.file(&format!("from/{name}"));
            let trash = |path: &Path| case.trash_item(path);
            let policy = ConflictPolicy::new(choice, &trash);
            let outcome = run(transfer, &source, &case.to, &policy).unwrap();
            assert_eq!(Path::new(&outcome.dest), case.to.join(name));
        }
        assert_eq!(child_count(&case.trash), 0);
    }
}

#[test]
fn replace_never_loses_the_source() {
    // Moving /a/b/b to /a would trash the folder that holds it.
    for (label, transfer) in TRANSFERS {
        let case = Case::new("replace_parent");
        fs::create_dir_all(case.to.join("b/b")).unwrap();
        let error = case.replace(transfer, &case.to.join("b/b")).unwrap_err();
        assert_eq!(error, REPLACE_LOSES_SOURCE, "{label}");
        assert!(case.to.join("b/b").is_dir());
    }

    // Copying an item over itself, also through a link to its folder.
    let case = Case::new("replace_itself");
    let file = case.root.file("to/a.txt");
    let alias = case.root.0.join("alias");
    symlink(&case.to, &alias).unwrap();
    for source in [file.clone(), alias.join("a.txt")] {
        let error = case.replace(copy_entry_core, &source).unwrap_err();
        assert_eq!(error, REPLACE_LOSES_SOURCE);
    }

    // A link over the item it points to would end up pointing to itself.
    let link = case.from.join("a.txt");
    symlink(&file, &link).unwrap();
    for (label, transfer) in TRANSFERS {
        let error = case.replace(transfer, &link).unwrap_err();
        assert_eq!(error, REPLACE_LOSES_SOURCE, "{label}");
    }
    assert!(file.is_file() && link.is_symlink());
    assert_eq!(child_count(&case.trash), 0);

    // The other way round is fine: only the link goes to the Trash.
    let case = Case::new("replace_link");
    let file = case.root.file("from/a.txt");
    symlink(&file, case.to.join("a.txt")).unwrap();
    case.replace(copy_entry_core, &file).unwrap();
    assert!(!case.to.join("a.txt").is_symlink() && file.is_file());
}

#[test]
fn a_failed_trash_changes_nothing() {
    for (label, transfer) in TRANSFERS {
        let case = Case::new("trash_fails");
        let source = case.root.file("from/a.txt");
        fs::write(case.to.join("a.txt"), "old").unwrap();
        let policy = ConflictPolicy::Replace(&|_| Err("no Trash here".to_string()));

        let error = run(transfer, &source, &case.to, &policy).unwrap_err();
        assert!(error.contains("no Trash here"), "{label}: {error}");
        assert!(is_marked(Kind::File, &case.to.join("a.txt"), "old"));
        assert_eq!(child_count(&case.to), 1, "{label}");
        assert!(source.is_file(), "{label}");
    }
}

#[test]
fn a_failed_rename_brings_the_old_item_back() {
    let case = Case::new("rename_fails");
    let wanted = case.to.join("a.txt");
    fs::write(&wanted, "old").unwrap();
    let name = OsStr::new("a.txt");
    let mut fail = |_: &Path| Err(io::Error::from(ErrorKind::CrossesDevices));

    let trash = |path: &Path| case.trash_item(path);
    let error = place(&ConflictPolicy::Replace(&trash), &case.to, name, &mut fail).unwrap_err();
    // The kind is kept: a move uses it to fall back to copy + delete.
    assert_eq!(error.kind(), ErrorKind::CrossesDevices);
    assert!(is_marked(Kind::File, &wanted, "old"));
    assert_eq!(child_count(&case.trash), 0);

    // Not every platform tells where the item went: then the message has to.
    let silent = |path: &Path| case.trash_item(path).map(|_| None);
    let error = place(&ConflictPolicy::Replace(&silent), &case.to, name, &mut fail).unwrap_err();
    assert!(error.to_string().contains("is in the Trash"), "{error}");
    assert_eq!(child_count(&case.trash), 1);
}

#[test]
fn a_cancelled_replace_changes_nothing() {
    let case = Case::new("replace_cancel");
    let source = case.root.file("from/a.txt");
    fs::write(case.to.join("a.txt"), "old").unwrap();
    let cancel = CancelFlag::default();
    cancel.cancel();

    let result = copy_entry_core(
        source.to_str().unwrap(),
        case.to.to_str().unwrap(),
        &ConflictPolicy::Replace(&|path| case.trash_item(path)),
        &mut |_, _| {},
        &cancel,
    );
    assert_eq!(result.unwrap_err(), TRANSFER_CANCELLED);
    assert!(is_marked(Kind::File, &case.to.join("a.txt"), "old"));
    assert_eq!(child_count(&case.to), 1);
    assert_eq!(child_count(&case.trash), 0);
}

#[test]
fn conflicts_are_found_before_starting() {
    let case = Case::new("find_conflicts");
    let other = case.root.dir("other");
    for path in ["from/taken", "from/free", "from/b", "to/taken", "to/own"] {
        case.root.file(path);
    }
    // A second source with the same name keeps both, and so does one already in the folder.
    fs::write(other.join("taken"), "other").unwrap();
    // A broken link takes its name too.
    symlink("missing", case.to.join("b")).unwrap();
    fs::create_dir_all(case.to.join("nested/nested")).unwrap();

    let sources = [
        case.from.join("taken"),
        other.join("taken"),
        case.from.join("free"),
        case.from.join("b"),
        case.to.join("own"),
        case.to.join("nested/nested"),
    ];
    let sources = sources.map(|path| path.to_str().unwrap().to_string());
    let found = find_name_conflicts_core(&sources, case.to.to_str().unwrap()).unwrap();
    let seen: Vec<_> = found
        .iter()
        .map(|c| (c.existing.name.as_str(), c.can_replace))
        .collect();
    assert_eq!(seen, [("taken", true), ("b", true), ("nested", false)]);
    assert_eq!(found[0].source.path, case.from.join("taken"));
}
