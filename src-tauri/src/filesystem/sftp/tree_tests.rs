// The tree walkers against a real OpenSSH `sftp-server`, talking to it directly: no network, login
// or SSH involved. "Remote" paths are folders inside the test's own temporary folder.

use std::fs;
use std::os::fd::OwnedFd;
use std::os::unix::fs::symlink;
use std::os::unix::net::UnixStream;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};

use super::links::{detect_link_order, LinkOrder};
use super::*;
use crate::filesystem::test_dir::{child_count, TestDir};

// macOS, Debian/Ubuntu, Fedora, Arch.
const SFTP_SERVERS: &[&str] = &[
    "/usr/libexec/sftp-server",
    "/usr/lib/openssh/sftp-server",
    "/usr/libexec/openssh/sftp-server",
    "/usr/lib/ssh/sftp-server",
];

pub(super) struct Server {
    pub(super) sftp: SftpSession,
    process: Child,
}

impl Server {
    // None when this machine has no OpenSSH server installed.
    pub(super) async fn start() -> Option<Self> {
        let Some(program) = SFTP_SERVERS.iter().find(|path| Path::new(path).exists()) else {
            eprintln!("skipped: no sftp-server on this machine");
            return None;
        };
        let (ours, theirs) = UnixStream::pair().unwrap();
        let process = Command::new(program)
            .stdin(Stdio::from(OwnedFd::from(theirs.try_clone().unwrap())))
            .stdout(Stdio::from(OwnedFd::from(theirs)))
            .spawn()
            .unwrap();
        ours.set_nonblocking(true).unwrap();
        let stream = tokio::net::UnixStream::from_std(ours).unwrap();
        let sftp = SftpSession::new(stream).await.unwrap();
        Some(Server { sftp, process })
    }
}

impl Drop for Server {
    fn drop(&mut self) {
        let _ = self.process.kill();
        let _ = self.process.wait();
    }
}

pub(super) fn text(path: &Path) -> String {
    path.to_str().unwrap().to_string()
}

fn target(link: PathBuf) -> String {
    text(&fs::read_link(link).unwrap())
}

// A folder with a file, a good link, a broken link, a loop and a link that leaves it.
fn sample(test: &TestDir) -> PathBuf {
    let source = test.dir("source");
    fs::create_dir(source.join("inner")).unwrap();
    fs::write(source.join("inner/a.txt"), b"content").unwrap();
    symlink("inner/a.txt", source.join("good")).unwrap();
    symlink("missing", source.join("broken")).unwrap();
    symlink("..", source.join("inner/loop")).unwrap();
    symlink("../elsewhere", source.join("outside")).unwrap();
    source
}

fn assert_sample(copy: &Path) {
    assert_eq!(fs::read(copy.join("inner/a.txt")).unwrap(), b"content");
    assert_eq!(target(copy.join("good")), "inner/a.txt");
    assert_eq!(target(copy.join("broken")), "missing");
    assert_eq!(target(copy.join("inner/loop")), "..");
    assert_eq!(target(copy.join("outside")), "../elsewhere");
    // Nothing else, such as the link used to test the server.
    assert_eq!(child_count(copy), 4);
    assert_eq!(child_count(&copy.join("inner")), 2);
}

pub(super) fn progress(report: &(dyn Fn(u64, u64) + Send + Sync)) -> ProgressState<'_> {
    ProgressState {
        done: AtomicU64::new(0),
        total: 0,
        report,
        cancel: Box::leak(Box::default()),
        chunk: CHUNK_LARGE,
    }
}

const KEEP_BOTH: ConflictPolicy<'_> = ConflictPolicy::KeepBoth;

fn to<'a>(dir: &'a str, name: &'a str) -> Destination<'a> {
    Destination {
        dir,
        name,
        on_conflict: OnConflict::KeepBoth,
    }
}

// Names left in a folder that belong to a copy in progress.
fn partials(dir: &Path) -> usize {
    let names = fs::read_dir(dir).unwrap().map(|e| e.unwrap().file_name());
    names
        .filter(|name| name.to_string_lossy().starts_with(".sfb-partial-"))
        .count()
}

pub(super) fn silent(_done: u64, _total: u64) {}

#[tokio::test]
async fn openssh_expects_the_link_target_first() {
    let Some(server) = Server::start().await else {
        return;
    };
    let test = TestDir::new("sftp_link_order");
    let order = detect_link_order(&server.sftp, &text(&test.0)).await;
    assert_eq!(order, Ok(LinkOrder::TargetFirst));
    assert_eq!(child_count(&test.0), 0);
}

#[tokio::test]
async fn links_survive_upload_download_and_remote_copy() {
    let Some(server) = Server::start().await else {
        return;
    };
    let test = TestDir::new("sftp_links");
    let source = sample(&test);
    let prog = progress(&silent);

    let up = test.0.join("up");
    let links = Links::new(false);
    upload(&server.sftp, source, text(&up), Walk::new(&prog, &links))
        .await
        .unwrap();
    assert_sample(&up);
    assert_eq!(links.outside(), 1);

    let down = test.0.join("down");
    let links = Links::new(false);
    download_tree(&server.sftp, text(&up), down.clone(), Walk::new(&prog, &links))
        .await
        .unwrap();
    assert_sample(&down);
    assert_eq!(links.outside(), 1);

    let copy = test.0.join("copy");
    let links = Links::new(true);
    let walk = Walk::new(&prog, &links);
    remote_copy(&server.sftp, &server.sftp, text(&up), text(&copy), walk)
        .await
        .unwrap();
    assert_sample(&copy);
    assert_eq!(links.outside(), 1);

    // The size shown as total is what was really copied: links add nothing.
    let size = b"content".len() as u64;
    assert_eq!(remote_tree_size(&server.sftp, &text(&up)).await, size);
    assert_eq!(local_tree_size(&down), size);
    assert_eq!(prog.done.load(Ordering::Relaxed), size * 3);
}

#[tokio::test]
async fn a_download_never_writes_through_an_existing_item() {
    let Some(server) = Server::start().await else {
        return;
    };
    let test = TestDir::new("sftp_no_overwrite");
    let remote = test.file("remote.txt");
    let victim = test.0.join("victim.txt");
    fs::write(&victim, b"mine").unwrap();
    let link = test.0.join("link.txt");
    symlink(&victim, &link).unwrap();

    let prog = progress(&silent);
    let links = Links::new(false);
    let walk = Walk::new(&prog, &links);
    let result = download_tree(&server.sftp, text(&remote), link, walk).await;
    assert!(result.is_err());
    assert_eq!(fs::read(&victim).unwrap(), b"mine");
}

#[tokio::test]
async fn a_broken_link_on_the_server_keeps_its_name() {
    let Some(server) = Server::start().await else {
        return;
    };
    let test = TestDir::new("sftp_taken_name");
    symlink("missing", test.0.join("a.txt")).unwrap();
    let dir = text(&test.0);
    let dest = unique_remote(&server.sftp, &dir, "a.txt").await.unwrap();
    assert_eq!(dest, format!("{dir}/a (2).txt"));
}

#[tokio::test]
async fn special_files_are_refused() {
    let Some(server) = Server::start().await else {
        return;
    };
    let test = TestDir::new("sftp_special");
    let socket = test.0.join("socket");
    let _listener = std::os::unix::net::UnixListener::bind(&socket).unwrap();
    let prog = progress(&silent);
    let links = Links::new(false);
    let walk = Walk::new(&prog, &links);

    let up = text(&test.0.join("up"));
    let error = upload(&server.sftp, socket.clone(), up, walk)
        .await
        .unwrap_err();
    assert!(error.contains(SPECIAL_FILE_ERROR), "{error}");

    let down = test.0.join("down");
    let error = download_tree(&server.sftp, text(&socket), down, walk)
        .await
        .unwrap_err();
    assert!(error.contains(SPECIAL_FILE_ERROR), "{error}");
}

#[tokio::test]
async fn finished_copies_get_a_free_name_and_leave_nothing_else() {
    let Some(server) = Server::start().await else {
        return;
    };
    let test = TestDir::new("sftp_place");
    let source = sample(&test);
    let dir = test.dir("dir");
    fs::create_dir(dir.join("source")).unwrap();
    let prog = progress(&silent);
    let links = Links::new(false);
    let walk = Walk::new(&prog, &links);
    let sftp = &server.sftp;

    let up = upload_item(sftp, source.clone(), to(&text(&dir), "source"), walk)
        .await
        .unwrap()
        .dest;
    assert_eq!(up, text(&dir.join("source (2)")));
    let copy = remote_copy_item(sftp, sftp, up.clone(), to(&text(&dir), "source"), true, walk)
        .await
        .unwrap()
        .dest;
    assert_eq!(copy, text(&dir.join("source (3)")));
    let down = download_item(sftp, copy.clone(), &text(&dir), "source", &KEEP_BOTH, walk)
        .await
        .unwrap()
        .dest;
    assert_eq!(down, dir.join("source (4)"));

    for path in [up, copy, text(&down)] {
        assert_sample(Path::new(&path));
    }
    assert_eq!(child_count(&dir), 4);
}

#[tokio::test]
async fn a_failed_copy_leaves_nothing_and_names_the_item() {
    let Some(server) = Server::start().await else {
        return;
    };
    let test = TestDir::new("sftp_failed");
    let source = sample(&test);
    // Copied or not before the socket is reached: either way nothing may stay.
    let _listener = std::os::unix::net::UnixListener::bind(source.join("socket")).unwrap();
    let dir = test.dir("dir");
    let prog = progress(&silent);
    let links = Links::new(false);
    let walk = Walk::new(&prog, &links);
    let sftp = &server.sftp;

    let up = upload_item(sftp, source.clone(), to(&text(&dir), "source"), walk).await;
    let down = download_item(sftp, text(&source), &text(&dir), "source", &KEEP_BOTH, walk).await;
    let copy = remote_copy_item(sftp, sftp, text(&source), to(&text(&dir), "source"), true, walk).await;
    for error in [up.unwrap_err(), down.unwrap_err(), copy.unwrap_err()] {
        assert!(error.contains(SPECIAL_FILE_ERROR), "{error}");
    }
    assert_eq!(child_count(&dir), 0);

    // The message must not show the temporary name.
    let missing = text(&test.0.join("missing"));
    let file = source.join("inner/a.txt");
    let error = upload_item(sftp, file, to(&missing, "a.txt"), walk)
        .await
        .unwrap_err();
    assert!(error.contains("a.txt") && !error.contains(".sfb-partial"), "{error}");
}

#[tokio::test]
async fn cancelling_halfway_leaves_nothing_and_keeps_the_source() {
    let Some(server) = Server::start().await else {
        return;
    };
    let test = TestDir::new("sftp_cancel");
    let source = test.dir("source");
    let size = 8 * PROGRESS_STEP;
    fs::write(source.join("big"), vec![7u8; size as usize]).unwrap();
    let dir = test.dir("dir");
    let sftp = &server.sftp;

    for kind in ["upload", "download", "remote copy"] {
        // Cancels itself at the first progress report, when part of the file is already written.
        let cancel = CancelFlag::default();
        let seen = AtomicU64::new(0);
        let stop = |done: u64, _total: u64| {
            assert_eq!(partials(&dir), 1);
            seen.store(done, Ordering::Relaxed);
            cancel.cancel();
        };
        let prog = ProgressState {
            done: AtomicU64::new(0),
            total: size,
            report: &stop,
            cancel: &cancel,
            chunk: CHUNK_LARGE,
        };
        let links = Links::new(false);
        let walk = Walk::new(&prog, &links);
        let (from, dest) = (text(&source), text(&dir));
        let result = match kind {
            "upload" => upload_item(sftp, source.clone(), to(&dest, "source"), walk)
                .await
                .map(|placed| placed.dest),
            "download" => download_item(sftp, from, &dest, "source", &KEEP_BOTH, walk)
                .await
                .map(|placed| text(&placed.dest)),
            _ => remote_copy_item(sftp, sftp, from, to(&dest, "source"), true, walk)
                .await
                .map(|placed| placed.dest),
        };
        assert_eq!(result, Err(TRANSFER_CANCELLED.to_string()), "{kind}");
        let done = seen.load(Ordering::Relaxed);
        assert!(done > 0 && done < size, "{kind}: {done}");
        assert_eq!(child_count(&dir), 0, "{kind}");
        assert_eq!(fs::metadata(source.join("big")).unwrap().len(), size);
    }
    // The session still works after requests were abandoned.
    assert_eq!(remote_tree_size(sftp, &text(&source)).await, size);
}

#[tokio::test]
async fn a_stalled_network_does_not_block_the_cancel() {
    let cancel = CancelFlag::default();
    let prog = ProgressState {
        done: AtomicU64::new(0),
        total: 0,
        report: &silent,
        cancel: &cancel,
        chunk: CHUNK_LARGE,
    };
    // The other end stays open but never sends anything.
    let (mut reader, _silent_end) = tokio::io::duplex(64);
    let mut writer = tokio::io::sink();
    let copy = copy_stream(&mut reader, &mut writer, &prog);
    let click = async {
        tokio::time::sleep(CANCEL_POLL / 2).await;
        cancel.cancel();
    };
    let both = async { tokio::join!(copy, click).0 };
    let result = tokio::time::timeout(CANCEL_POLL * 10, both).await;
    assert_eq!(result, Ok(Err(TRANSFER_CANCELLED.to_string())));
}

#[tokio::test]
async fn a_lost_connection_names_the_leftover() {
    let Some(mut server) = Server::start().await else {
        return;
    };
    let test = TestDir::new("sftp_lost");
    let dir = test.dir("dir");
    let source = test.file("a.txt");
    server.process.kill().unwrap();
    server.process.wait().unwrap();
    let prog = progress(&silent);
    let links = Links::new(false);
    let walk = Walk::new(&prog, &links);
    let error = upload_item(&server.sftp, source.clone(), to(&text(&dir), "a.txt"), walk)
        .await
        .unwrap_err();
    assert!(error.contains("may remain on the server"), "{error}");
    assert!(error.contains(".sfb-partial-"), "{error}");
    assert!(source.exists());
}

#[tokio::test]
async fn openssh_takes_large_pieces() {
    let Some(server) = Server::start().await else {
        return;
    };
    let test = TestDir::new("sftp_chunk");
    let dir = text(&test.0);
    assert_eq!(write_chunk(&server.sftp, &dir).await, CHUNK_LARGE);

    // Not a multiple of the piece size, and different everywhere, so a lost or moved piece shows.
    let content: Vec<u8> = (0..CHUNK_LARGE * 3 + 7)
        .map(|i| (i ^ (i >> 8) ^ (i >> 16)) as u8)
        .collect();
    let source = test.0.join("big");
    fs::write(&source, &content).unwrap();
    let prog = progress(&silent);
    let links = Links::new(false);
    let walk = Walk::new(&prog, &links);
    let up = upload_item(&server.sftp, source, to(&dir, "up"), walk)
        .await
        .unwrap()
        .dest;
    let down = download_item(&server.sftp, up.clone(), &dir, "down", &KEEP_BOTH, walk)
        .await
        .unwrap()
        .dest;
    assert!(fs::read(up).unwrap() == content);
    assert!(fs::read(down).unwrap() == content);
}
