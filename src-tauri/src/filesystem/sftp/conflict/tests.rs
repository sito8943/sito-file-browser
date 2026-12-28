// Against a real OpenSSH `sftp-server` (see tree_tests.rs). "from" holds the source and "to" the
// existing item.

use std::fs;
use std::os::unix::fs::{symlink, PermissionsExt};

use super::super::links::Links;
use super::super::tree_tests::{progress, silent, text, Server};
use super::super::{download_item, remote_copy_item, upload_item, Walk};
use super::*;
use crate::filesystem::conflict::ConflictPolicy;
use crate::filesystem::test_dir::{child_count, TestDir};

struct Case {
    test: TestDir,
    from: PathBuf,
    to: PathBuf,
}

impl Case {
    fn new(name: &str) -> Self {
        let test = TestDir::new(name);
        let (from, to) = (test.dir("from"), test.dir("to"));
        fs::write(from.join("a.txt"), b"new").unwrap();
        fs::write(to.join("a.txt"), b"old").unwrap();
        Case { test, from, to }
    }
}

fn destination(dir: &str, on_conflict: OnConflict) -> Destination<'_> {
    Destination {
        dir,
        name: "a.txt",
        on_conflict,
    }
}

#[tokio::test]
async fn replacing_on_the_server_leaves_only_the_new_item() {
    let Some(server) = Server::start().await else {
        return;
    };
    let sftp = &server.sftp;
    let prog = progress(&silent);
    for kind in ["upload", "remote copy", "move"] {
        for existing in ["file", "folder", "link", "broken link"] {
            let case = Case::new("sftp_replace");
            let taken = case.to.join("a.txt");
            let linked = case.test.dir("linked");
            fs::write(linked.join("kept.txt"), b"kept").unwrap();
            if existing != "file" {
                fs::remove_file(&taken).unwrap();
            }
            match existing {
                "folder" => {
                    fs::create_dir_all(taken.join("inner")).unwrap();
                    fs::write(taken.join("inner/b.txt"), b"old").unwrap();
                }
                "link" => symlink(&linked, &taken).unwrap(),
                "broken link" => symlink("missing", &taken).unwrap(),
                _ => {}
            }

            let (source, dir) = (case.from.join("a.txt"), text(&case.to));
            let to = destination(&dir, OnConflict::Replace);
            let links = Links::new(false);
            let walk = Walk::new(&prog, &links);
            let from = text(&source);
            let placed = match kind {
                "upload" => upload_item(sftp, source.clone(), to, walk).await,
                "remote copy" => remote_copy_item(sftp, sftp, from, to, false, walk).await,
                _ => place_remote(sftp, &from, to).await,
            };
            let expected = PlacedRemote {
                dest: text(&taken),
                leftover: None,
            };
            assert_eq!(placed, Ok(expected), "{kind} over a {existing}");
            assert_eq!(fs::read(&taken).unwrap(), b"new");
            assert!(!fs::symlink_metadata(&taken).unwrap().is_symlink());
            assert_eq!(child_count(&case.to), 1);
            assert_eq!(source.exists(), kind != "move");
            // A link is deleted as a link.
            assert_eq!(fs::read(linked.join("kept.txt")).unwrap(), b"kept");
        }
    }
}

#[tokio::test]
async fn a_failed_replacement_keeps_the_existing_item() {
    let Some(server) = Server::start().await else {
        return;
    };
    let case = Case::new("sftp_replace_fails");
    let missing = text(&case.from.join("missing"));
    let dir = text(&case.to);
    let placed = place_remote(
        &server.sftp,
        &missing,
        destination(&dir, OnConflict::Replace),
    )
    .await;
    assert!(placed.is_err());
    assert_eq!(fs::read(case.to.join("a.txt")).unwrap(), b"old");
    assert_eq!(child_count(&case.to), 1);
}

#[tokio::test]
async fn what_could_not_be_deleted_is_named() {
    let Some(server) = Server::start().await else {
        return;
    };
    let case = Case::new("sftp_leftover");
    let taken = case.to.join("a.txt");
    fs::remove_file(&taken).unwrap();
    // Its content can't be deleted, but it can be renamed.
    let locked = taken.join("locked");
    fs::create_dir_all(&locked).unwrap();
    fs::write(locked.join("b.txt"), b"old").unwrap();
    fs::set_permissions(&locked, fs::Permissions::from_mode(0o500)).unwrap();

    let (from, dir) = (text(&case.from.join("a.txt")), text(&case.to));
    let placed = place_remote(&server.sftp, &from, destination(&dir, OnConflict::Replace))
        .await
        .unwrap();
    assert_eq!(fs::read(&taken).unwrap(), b"new");
    let leftover = PathBuf::from(placed.leftover.unwrap());
    let unlocked = fs::Permissions::from_mode(0o700);
    fs::set_permissions(leftover.join("locked"), unlocked).unwrap();
    assert!(leftover.join("locked/b.txt").exists());
}

#[tokio::test]
async fn failing_on_a_taken_name_changes_nothing() {
    let Some(server) = Server::start().await else {
        return;
    };
    let case = Case::new("sftp_fail");
    let (from, dir) = (text(&case.from.join("a.txt")), text(&case.to));
    let to = destination(&dir, OnConflict::Fail);
    let taken = Err(NAME_TAKEN.to_string());
    assert_eq!(check(&server.sftp, None, to).await, taken);
    let placed = place_remote(&server.sftp, &from, to).await;
    assert_eq!(placed, Err(NAME_TAKEN.to_string()));
    assert_eq!(fs::read(case.to.join("a.txt")).unwrap(), b"old");
    assert_eq!(fs::read(from).unwrap(), b"new");
}

#[tokio::test]
async fn a_replaced_local_file_goes_to_the_trash() {
    let Some(server) = Server::start().await else {
        return;
    };
    let case = Case::new("sftp_download_replace");
    let in_trash = case.test.dir("trash").join("a.txt");
    let trash = |path: &Path| {
        fs::rename(path, &in_trash).map_err(|e| e.to_string())?;
        Ok(Some(in_trash.clone()))
    };
    let prog = progress(&silent);
    let links = Links::new(false);
    let walk = Walk::new(&prog, &links);
    let (from, dir) = (text(&case.from.join("a.txt")), text(&case.to));
    let sftp = &server.sftp;

    let fail = download_item(sftp, from.clone(), &dir, "a.txt", &ConflictPolicy::Fail, walk).await;
    assert_eq!(fail, Err(NAME_TAKEN.to_string()));

    let policy = ConflictPolicy::Replace(&trash);
    let placed = download_item(sftp, from, &dir, "a.txt", &policy, walk)
        .await
        .unwrap();
    assert_eq!(placed.dest, case.to.join("a.txt"));
    assert_eq!(placed.replaced_in_trash.as_deref(), Some(in_trash.as_path()));
    assert_eq!(fs::read(case.to.join("a.txt")).unwrap(), b"new");
    assert_eq!(fs::read(&in_trash).unwrap(), b"old");
    assert_eq!(child_count(&case.to), 1);
}

// The source must never be what gets deleted, however it is reached.
#[tokio::test]
async fn replacing_never_deletes_the_source() {
    let Some(server) = Server::start().await else {
        return;
    };
    let sftp = &server.sftp;
    let test = TestDir::new("sftp_keeps_source");
    let dir = test.dir("dir");
    let file = dir.join("a.txt");
    fs::write(&file, b"mine").unwrap();
    symlink(&dir, test.0.join("alias")).unwrap();
    symlink(&file, test.dir("links").join("a.txt")).unwrap();
    // "a.txt" here is a folder that contains the source.
    let outer = test.dir("outer");
    fs::create_dir(outer.join("a.txt")).unwrap();
    fs::write(outer.join("a.txt/a.txt"), b"mine").unwrap();

    let real = text(&dir);
    let cases = [
        (text(&file), real.clone()),
        (text(&test.0.join("alias/a.txt")), real.clone()),
        (text(&file), text(&test.0.join("alias"))),
        // A link that points to the existing item.
        (text(&test.0.join("links/a.txt")), real.clone()),
        (text(&outer.join("a.txt/a.txt")), text(&outer)),
        // A server may ignore case.
        (text(&dir.join("A.TXT")), real),
    ];
    let prog = progress(&silent);
    let links = Links::new(false);
    let walk = Walk::new(&prog, &links);
    let refused = REPLACE_LOSES_SOURCE.to_string();
    for (source, dest) in &cases {
        let to = destination(dest, OnConflict::Replace);
        assert_eq!(
            check(sftp, Some(source), to).await,
            Err(refused.clone()),
            "{source} → {dest}"
        );
    }
    // Another connection, or this computer, that leads to the same files.
    for (source, dest) in &cases[..5] {
        let to = destination(dest, OnConflict::Replace);
        let before = child_count(Path::new(dest));
        let path = PathBuf::from(source);
        let up = upload_item(sftp, path, to, walk).await;
        assert_eq!(up, Err(refused.clone()), "upload {source}");
        let copy = remote_copy_item(sftp, sftp, source.clone(), to, false, walk).await;
        assert_eq!(copy, Err(refused.clone()), "copy {source}");
        let trash = |_: &Path| -> Result<Option<PathBuf>, String> { panic!("must not trash") };
        let policy = ConflictPolicy::Replace(&trash);
        let down = download_item(sftp, source.clone(), dest, "a.txt", &policy, walk).await;
        assert_eq!(down, Err(refused.clone()), "download {source}");
        assert_eq!(child_count(Path::new(dest)), before);
        assert_eq!(fs::read(source).unwrap(), b"mine");
    }
}

#[tokio::test]
async fn taken_names_are_found_once() {
    let Some(server) = Server::start().await else {
        return;
    };
    let test = TestDir::new("sftp_taken");
    let count = LOOKUPS_AT_ONCE * 2 + 1;
    for i in (0..count).step_by(2) {
        test.file(&format!("{i}"));
    }
    symlink("missing", test.0.join("broken")).unwrap();
    let mut items: Vec<_> = (0..count).map(|i| (i, format!("{i}"))).collect();
    items.push((count, "broken".to_string()));
    let found = taken_on_server(&server.sftp, &text(&test.0), items)
        .await
        .unwrap();
    let mut expected: Vec<_> = (0..count).step_by(2).collect();
    expected.push(count);
    assert_eq!(found.iter().map(|(i, _)| *i).collect::<Vec<_>>(), expected);

    let entry = describe(&server.sftp, "id", &text(&test.0.join("broken")))
        .await
        .unwrap();
    assert!(entry.metadata.is_broken_link && !entry.metadata.is_file);

    let names = [(1, "a.txt"), (2, "A.txt"), (3, "b.txt")];
    let names = names.map(|(i, name)| (i, name.to_string())).to_vec();
    let kept = without_repeated(names);
    assert_eq!(kept.iter().map(|(i, _)| *i).collect::<Vec<_>>(), [1, 3]);
}
