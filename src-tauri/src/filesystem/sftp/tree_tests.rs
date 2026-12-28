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

struct Server {
    sftp: SftpSession,
    process: Child,
}

impl Server {
    // None when this machine has no OpenSSH server installed.
    async fn start() -> Option<Self> {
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

fn text(path: &Path) -> String {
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

fn progress(report: &(dyn Fn(u64, u64) + Send + Sync)) -> ProgressState<'_> {
    ProgressState {
        done: AtomicU64::new(0),
        total: 0,
        report,
    }
}

fn silent(_done: u64, _total: u64) {}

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
