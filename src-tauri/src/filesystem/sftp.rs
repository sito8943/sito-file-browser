//! SSH / SFTP remote-browsing backend (phase 1: read-only). See SSH_PLAN.md.
//!
//! The app is path-driven: every filesystem command takes a `path` string. A remote path is just a
//! path with the `sftp://` scheme — `sftp://<connId>/absolute/remote/path`. `resolve` splits a raw
//! path into a local or remote `Target`; the routing commands in `fs.rs` dispatch on it. The local
//! cores are never touched; this module owns everything remote.
//!
//! `<connId>` refers to a saved connection (host/user/auth) rather than embedding `user@host:port`
//! in every path, so paths stay stable across edits.

mod conflict;
mod links;
#[cfg(all(test, unix))]
mod tree_tests;

use std::collections::HashMap;
use std::future::Future;
use std::path::{Path, PathBuf};
use std::pin::Pin;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, OnceLock};
use std::time::Duration;

use russh::client;
use russh::client::KeyboardInteractiveAuthResponse;
use russh::keys::agent::client::AgentClient;
use russh::keys::agent::AgentIdentity;
use russh::keys::ssh_key::HashAlg;
use russh::keys::{load_secret_key, PrivateKeyWithHashAlg};
use russh_sftp::client::error::Error as SftpError;
use russh_sftp::client::SftpSession;
use russh_sftp::protocol::{OpenFlags, StatusCode};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};
use tokio::sync::Mutex;

use super::conflict::{place, ConflictPolicy, OnConflict, Placed, NAME_TAKEN};
use super::copy::{is_special, remove_item, staging_name, Staging, SPECIAL_FILE_ERROR};
use super::fs::{remote_dir_entry, untitled_text_file_name, DirEntry};
use super::transfers::{CancelFlag, TransferOutcome, TRANSFER_CANCELLED};
pub use conflict::find_name_conflicts;
use conflict::{ensure_source_survives, place_remote, Destination, PlacedRemote, Source};
use links::{create_local_link, read_local_link, safe_child_name, Links};

// Path scheme that marks a remote path. Mirrors SFTP_SCHEME on the frontend (constants.ts).
pub const SFTP_SCHEME: &str = "sftp://";
// Connections live next to settings.toml / sidebar.toml in the app config dir.
const CONNECTIONS_FILE: &str = "connections.toml";
// Default SSH port when a connection omits one.
const SSH_DEFAULT_PORT: u16 = 22;
// Phase-1 fallbacks for secrets a connection doesn't inline (keeps them out of the toml during
// development). Phase 2 replaces all of these with the OS keychain.
const PASSWORD_ENV: &str = "SFB_SSH_PASSWORD";
const KEY_PASSPHRASE_ENV: &str = "SFB_SSH_KEY_PASSPHRASE";
// Private keys tried (in order) when a connection doesn't name one — mirrors what `ssh` looks for.
const DEFAULT_KEY_NAMES: &[&str] = &["id_ed25519", "id_ecdsa", "id_rsa"];
// Error prefix marking an authentication failure (vs network/other), so the frontend can prompt for
// credentials. Mirrored as SSH_AUTH_FAILED in the frontend (constants.ts).
const AUTH_FAILED_MARKER: &str = "SSH_AUTH_FAILED";
// Error prefix marking a changed host key (possible MITM), so the frontend shows a clear warning
// instead of a generic "connect failed". Mirrored as SSH_HOST_KEY_CHANGED in the frontend.
const HOST_KEY_CHANGED_MARKER: &str = "SSH_HOST_KEY_CHANGED";

// OS keychain for connection secrets (macOS Keychain). Keyed by "<connId>:<field>" under one
// service. On non-macOS the keyring backend isn't compiled in, so these no-op and secrets fall back
// to plaintext toml / env (phase-1 behaviour). See SSH_PLAN.md.
const KEYCHAIN_SERVICE: &str = "sito-file-browser-sftp";
const FIELD_PASSWORD: &str = "password";
const FIELD_KEY_PASSPHRASE: &str = "key-passphrase";

#[cfg(target_os = "macos")]
mod keychain {
    use keyring::Entry;

    fn entry(id: &str, field: &str) -> Result<Entry, String> {
        Entry::new(super::KEYCHAIN_SERVICE, &format!("{id}:{field}")).map_err(|e| e.to_string())
    }
    pub fn get(id: &str, field: &str) -> Option<String> {
        entry(id, field).ok()?.get_password().ok()
    }
    pub fn set(id: &str, field: &str, secret: &str) -> Result<(), String> {
        entry(id, field)?
            .set_password(secret)
            .map_err(|e| e.to_string())
    }
    // Best-effort clear (used when a field is left empty); a missing entry is fine.
    pub fn delete(id: &str, field: &str) {
        if let Ok(entry) = entry(id, field) {
            let _ = entry.delete_credential();
        }
    }
}

#[cfg(not(target_os = "macos"))]
mod keychain {
    pub fn get(_id: &str, _field: &str) -> Option<String> {
        None
    }
    pub fn set(_id: &str, _field: &str, _secret: &str) -> Result<(), String> {
        Ok(())
    }
    pub fn delete(_id: &str, _field: &str) {}
}

// A saved SSH connection. Phase 1 keeps an optional inline `password` purely for local testing;
// phase 2 moves secrets to the OS keychain and drops it from this struct. `password` round-trips
// through connections.toml but is stripped before reaching the frontend (see ConnectionInfo).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Connection {
    pub id: String,
    pub name: String,
    pub host: String,
    #[serde(default = "default_port")]
    pub port: u16,
    pub user: String,
    // Auth (all optional). With none set, the default `~/.ssh/id_*` keys are tried — like `ssh`.
    // `keyPath` picks a specific private key (may start with `~/`); `keyPassphrase` unlocks it.
    // `password` enables password / keyboard-interactive auth. Secrets round-trip through
    // connections.toml but are stripped before reaching the frontend (see ConnectionInfo).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub key_path: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub key_passphrase: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub password: Option<String>,
}

fn default_port() -> u16 {
    SSH_DEFAULT_PORT
}

// The non-secret view of a connection sent to the frontend (no password/passphrase). The key PATH
// is not a secret, and the edit dialog needs it to rehydrate the auth selector. Backs the sidebar rows.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConnectionInfo {
    pub id: String,
    pub name: String,
    pub host: String,
    pub port: u16,
    pub user: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub key_path: Option<String>,
}

impl From<Connection> for ConnectionInfo {
    fn from(c: Connection) -> Self {
        ConnectionInfo {
            id: c.id,
            name: c.name,
            host: c.host,
            port: c.port,
            user: c.user,
            key_path: c.key_path,
        }
    }
}

// The `connections.toml` shape: an array of `[[connection]]` tables.
#[derive(Debug, Default, Serialize, Deserialize)]
struct ConnectionsFile {
    #[serde(default)]
    connection: Vec<Connection>,
}

// Read the saved connections from a config dir. A missing file is not an error — it just means no
// connections yet. Shared by the GUI (via AppHandle) and the `sfb` CLI (which resolves its own dir).
pub fn load_connections_from(config_dir: &Path) -> Vec<Connection> {
    let Ok(text) = std::fs::read_to_string(config_dir.join(CONNECTIONS_FILE)) else {
        return Vec::new();
    };
    toml::from_str::<ConnectionsFile>(&text)
        .map(|file| file.connection)
        .unwrap_or_default()
}

// Read the saved connections from the app config dir (GUI path).
pub fn load_connections(app: &AppHandle) -> Vec<Connection> {
    match app.path().app_config_dir() {
        Ok(dir) => load_connections_from(&dir),
        Err(_) => Vec::new(),
    }
}

// Persist the given connection list to connections.toml, creating the dir/file if missing.
fn write_connections(config_dir: &Path, list: Vec<Connection>) -> Result<(), String> {
    let file = ConnectionsFile { connection: list };
    let text = toml::to_string_pretty(&file).map_err(|e| e.to_string())?;
    std::fs::create_dir_all(config_dir).map_err(|e| e.to_string())?;
    std::fs::write(config_dir.join(CONNECTIONS_FILE), text).map_err(|e| e.to_string())
}

// Insert or replace (by id) a connection and persist. Lets the `sfb` CLI provision connections
// headlessly (so an agent can set one up without the GUI). Returns whether it replaced an existing.
pub fn add_connection_to(config_dir: &Path, conn: Connection) -> Result<bool, String> {
    let mut list = load_connections_from(config_dir);
    let replaced = list.iter().any(|c| c.id == conn.id);
    list.retain(|c| c.id != conn.id);
    list.push(conn);
    write_connections(config_dir, list)?;
    Ok(replaced)
}

// Remove a connection by id and persist. Returns whether one was actually removed.
pub fn remove_connection_from(config_dir: &Path, id: &str) -> Result<bool, String> {
    let mut list = load_connections_from(config_dir);
    let before = list.len();
    list.retain(|c| c.id != id);
    let removed = list.len() != before;
    write_connections(config_dir, list)?;
    Ok(removed)
}

// A live SSH connection plus its SFTP session. The client handle must be kept alive for the session
// to stay open, so it's held here even though it's not accessed directly.
struct RemoteSession {
    _handle: client::Handle<ClientHandler>,
    sftp: SftpSession,
}

// One SFTP session per connection id, reused across commands (lazy-connect on first use).
type Pool = Mutex<HashMap<String, Arc<RemoteSession>>>;

fn pool() -> &'static Pool {
    static POOL: OnceLock<Pool> = OnceLock::new();
    POOL.get_or_init(|| Mutex::new(HashMap::new()))
}

// A per-connection async lock guarding the connect. Concurrent first-time reads for the same host
// (React StrictMode's double effect in dev, or two tabs opening it at once) would otherwise each
// open a separate SSH session; the lock makes the first connect and the rest reuse it.
fn connect_locks() -> &'static Mutex<HashMap<String, Arc<Mutex<()>>>> {
    static LOCKS: OnceLock<Mutex<HashMap<String, Arc<Mutex<()>>>>> = OnceLock::new();
    LOCKS.get_or_init(|| Mutex::new(HashMap::new()))
}

// russh client handler. Verifies the server's host key against ~/.ssh/known_hosts (the same file
// `ssh` uses) with trust-on-first-use: a known host must match, a new host is recorded and accepted,
// and a CHANGED key is rejected (possible MITM). Carries host/port since check_server_key only gets
// the key.
struct ClientHandler {
    host: String,
    port: u16,
    // Set when the recorded host key no longer matches — connect then fails, and open_session turns
    // this into a clear HOST_KEY_CHANGED error rather than a generic "connect failed".
    key_changed: Arc<AtomicBool>,
}

impl client::Handler for ClientHandler {
    type Error = russh::Error;

    async fn check_server_key(
        &mut self,
        server_public_key: &russh::keys::PublicKeyOrCertificate,
    ) -> Result<bool, Self::Error> {
        // russh 0.63 passes a key-or-certificate; known_hosts only deals in plain public keys.
        let server_public_key = &server_public_key.public_key();
        match russh::keys::known_hosts::check_known_hosts(&self.host, self.port, server_public_key)
        {
            // Known host, key matches.
            Ok(true) => Ok(true),
            // Unknown host — trust on first use and record it (like ssh's accept-new).
            Ok(false) => {
                eprintln!(
                    "[sftp] new host {}:{} — recording its key in known_hosts",
                    self.host, self.port
                );
                russh::keys::known_hosts::learn_known_hosts(
                    &self.host,
                    self.port,
                    server_public_key,
                )
                .ok();
                Ok(true)
            }
            // Recorded key changed → refuse (possible man-in-the-middle).
            Err(russh::keys::Error::KeyChanged { line }) => {
                eprintln!(
                    "[sftp] HOST KEY CHANGED for {}:{} (known_hosts line {line}) — refusing to \
                     connect (possible MITM). If the server was legitimately rebuilt, remove the \
                     old line from ~/.ssh/known_hosts.",
                    self.host, self.port
                );
                self.key_changed.store(true, Ordering::Relaxed);
                Ok(false)
            }
            // No known_hosts file yet / parse error → treat as first use and record.
            Err(other) => {
                eprintln!(
                    "[sftp] known_hosts check for {}:{}: {other} — recording key",
                    self.host, self.port
                );
                russh::keys::known_hosts::learn_known_hosts(
                    &self.host,
                    self.port,
                    server_public_key,
                )
                .ok();
                Ok(true)
            }
        }
    }
}

// Expand a leading `~/` to $HOME in a key path.
fn expand_home(path: &str) -> PathBuf {
    match (path.strip_prefix("~/"), std::env::var("HOME").ok()) {
        (Some(rest), Some(home)) => PathBuf::from(home).join(rest),
        _ => PathBuf::from(path),
    }
}

// The private keys to try, in order: the connection's explicit `keyPath` if set, else the common
// ~/.ssh/id_* defaults (mirrors what `ssh` probes).
fn candidate_keys(conn: &Connection) -> Vec<PathBuf> {
    if let Some(path) = &conn.key_path {
        return vec![expand_home(path)];
    }
    match std::env::var("HOME").ok() {
        Some(home) => DEFAULT_KEY_NAMES
            .iter()
            .map(|name| PathBuf::from(&home).join(".ssh").join(name))
            .collect(),
        None => Vec::new(),
    }
}

// Signature hashes to offer for one key. Every rejected offer counts against the server's
// MaxAuthTries (often 3), so a non-RSA key (ed25519/ecdsa, which ignore the hash) gets exactly one
// attempt, and an RSA key uses the hash the server advertises in server-sig-algs. Only a server
// that doesn't advertise it gets the old sweep (legacy ssh-rsa first).
async fn signature_hashes(
    handle: &client::Handle<ClientHandler>,
    is_rsa: bool,
) -> Vec<Option<HashAlg>> {
    if !is_rsa {
        return vec![None];
    }
    match handle.best_supported_rsa_hash().await {
        Ok(Some(hash)) => vec![hash],
        _ => vec![None, Some(HashAlg::Sha512), Some(HashAlg::Sha256)],
    }
}

// Attempt auth via the running ssh-agent (SSH_AUTH_SOCK). This is how most people use keys —
// especially passphrase-protected ones the agent already holds unlocked — so it matches what plain
// `ssh` does. Returns Ok(false) (not an error) when there's no agent or it holds nothing useful.
async fn try_agent_auth(
    handle: &mut client::Handle<ClientHandler>,
    user: &str,
) -> Result<bool, String> {
    let mut agent = match AgentClient::connect_env().await {
        Ok(agent) => agent,
        Err(e) => {
            eprintln!("[sftp] no ssh-agent available: {e}");
            return Ok(false);
        }
    };
    let identities = agent
        .request_identities()
        .await
        .map_err(|e| format!("agent identities error: {e}"))?;
    eprintln!("[sftp] ssh-agent holds {} identit(ies)", identities.len());

    for identity in identities {
        // TODO: support certificate identities (AgentIdentity::Certificate) — used by SSH-CA setups
        // like Teleport/Vault. We only try plain public keys, so a host that requires cert auth via
        // the agent won't authenticate here (it works with plain `ssh`). Niche; see SSH_PLAN.md.
        let AgentIdentity::PublicKey { key, comment } = identity else {
            eprintln!("[sftp] skipping agent certificate identity (unsupported)");
            continue;
        };
        eprintln!("[sftp] trying agent key ({comment})");
        for hash in signature_hashes(handle, key.algorithm().is_rsa()).await {
            let result = handle
                .authenticate_publickey_with(user, key.clone(), hash, &mut agent)
                .await
                .map_err(|e| format!("agent auth error: {e}"))?;
            if result.success() {
                return Ok(true);
            }
        }
    }
    Ok(false)
}

// Attempt public-key auth with one private key (see signature_hashes for how many offers it makes).
// Returns Ok(true) if the server accepted the key, Ok(false) if it rejected it, Err if the key
// itself couldn't be loaded (bad passphrase / unsupported format).
async fn try_key_auth(
    handle: &mut client::Handle<ClientHandler>,
    user: &str,
    key_path: &Path,
    passphrase: Option<&str>,
) -> Result<bool, String> {
    let key = load_secret_key(key_path, passphrase).map_err(|e| e.to_string())?;
    let hashes = signature_hashes(handle, key.algorithm().is_rsa()).await;
    let key = Arc::new(key);
    for hash in hashes {
        let result = handle
            .authenticate_publickey(user, PrivateKeyWithHashAlg::new(key.clone(), hash))
            .await
            .map_err(|e| format!("publickey auth error: {e}"))?;
        if result.success() {
            return Ok(true);
        }
    }
    Ok(false)
}

// Attempt password auth, then keyboard-interactive (PAM) with the same password answering every
// prompt — servers with `PasswordAuthentication no` but keyboard-interactive on need the latter.
async fn try_password_auth(
    handle: &mut client::Handle<ClientHandler>,
    user: &str,
    password: &str,
) -> Result<bool, String> {
    let ok = handle
        .authenticate_password(user, password.to_string())
        .await
        .map_err(|e| format!("auth error: {e}"))?
        .success();
    if ok {
        return Ok(true);
    }

    eprintln!("[sftp] 'password' method refused, trying keyboard-interactive…");
    let mut response = handle
        .authenticate_keyboard_interactive_start(user, None)
        .await
        .map_err(|e| format!("auth error: {e}"))?;
    loop {
        match response {
            KeyboardInteractiveAuthResponse::Success => return Ok(true),
            KeyboardInteractiveAuthResponse::Failure { .. } => return Ok(false),
            KeyboardInteractiveAuthResponse::InfoRequest { prompts, .. } => {
                let answers = vec![password.to_string(); prompts.len()];
                response = handle
                    .authenticate_keyboard_interactive_respond(answers)
                    .await
                    .map_err(|e| format!("auth error: {e}"))?;
            }
        }
    }
}

// Try the connection's private key(s) from disk (its keyPath, or the ~/.ssh/id_* defaults). Needs a
// passphrase for encrypted keys. A key that won't load (encrypted without passphrase, bad format)
// is logged and skipped rather than aborting.
async fn try_disk_keys(handle: &mut client::Handle<ClientHandler>, conn: &Connection) -> bool {
    // Secret resolution order everywhere: OS keychain → inline toml → env var.
    let passphrase = keychain::get(&conn.id, FIELD_KEY_PASSPHRASE)
        .or_else(|| conn.key_passphrase.clone())
        .or_else(|| std::env::var(KEY_PASSPHRASE_ENV).ok());
    for key_path in candidate_keys(conn) {
        if !key_path.exists() {
            continue;
        }
        eprintln!("[sftp] trying key {}", key_path.display());
        match try_key_auth(handle, &conn.user, &key_path, passphrase.as_deref()).await {
            Ok(true) => {
                eprintln!("[sftp] authenticated with key {}", key_path.display());
                return true;
            }
            Ok(false) => eprintln!("[sftp] key {} rejected by server", key_path.display()),
            Err(e) => eprintln!("[sftp] key {} unusable: {e}", key_path.display()),
        }
    }
    false
}

// Open a fresh SSH connection, authenticate (keys/agent, then password), and start an SFTP session.
// Logs each step to stderr (visible in the `tauri dev` terminal) so connection problems are
// diagnosable — remote failures otherwise surface only as an empty folder.
async fn open_session(conn: &Connection) -> Result<RemoteSession, String> {
    eprintln!(
        "[sftp] connecting to {}@{}:{}",
        conn.user, conn.host, conn.port
    );
    let config = Arc::new(client::Config::default());
    let key_changed = Arc::new(AtomicBool::new(false));
    let handler = ClientHandler {
        host: conn.host.clone(),
        port: conn.port,
        key_changed: key_changed.clone(),
    };
    let mut handle = client::connect(config, (conn.host.as_str(), conn.port), handler)
        .await
        .map_err(|e| {
            // A changed host key makes the handshake fail — report it clearly (see the marker).
            if key_changed.load(Ordering::Relaxed) {
                format!(
                    "{HOST_KEY_CHANGED_MARKER}: the host key for {} changed",
                    conn.host
                )
            } else {
                eprintln!("[sftp] connect failed: {e}");
                format!("connect failed: {e}")
            }
        })?;
    eprintln!("[sftp] tcp/ssh handshake ok, authenticating…");

    // Public-key auth. Like `ssh` with an IdentityFile, a connection's explicit keyPath goes first:
    // every rejected key counts against the server's MaxAuthTries, so unrelated agent keys tried
    // first can get us disconnected before the right key is offered. Without a keyPath, the agent
    // (how keys are normally used, esp. encrypted ones it holds unlocked) goes first, then the
    // common ~/.ssh/id_* files.
    let mut authed = false;
    if conn.key_path.is_some() {
        authed = try_disk_keys(&mut handle, conn).await;
    }
    if !authed {
        eprintln!("[sftp] trying ssh-agent…");
        authed = try_agent_auth(&mut handle, &conn.user).await?;
        if authed {
            eprintln!("[sftp] authenticated via ssh-agent");
        }
    }
    if !authed && conn.key_path.is_none() {
        authed = try_disk_keys(&mut handle, conn).await;
    }

    // 2) Password / keyboard-interactive — only if a password is configured and keys didn't work.
    if !authed {
        if let Some(password) = keychain::get(&conn.id, FIELD_PASSWORD)
            .or_else(|| conn.password.clone())
            .or_else(|| std::env::var(PASSWORD_ENV).ok())
        {
            eprintln!("[sftp] trying password / keyboard-interactive…");
            authed = try_password_auth(&mut handle, &conn.user, &password).await?;
        }
    }

    if !authed {
        eprintln!(
            "[sftp] authentication REJECTED for {}@{} — no key accepted{}. Check that your \
             public key is in the server's ~/.ssh/authorized_keys, or set a keyPath/password.",
            conn.user,
            conn.host,
            if conn.password.is_some() {
                " and password rejected"
            } else {
                " (no password set)"
            }
        );
        // Prefixed with a stable marker so the frontend can recognise an auth failure (vs a network
        // error) and prompt for a password/passphrase instead of showing a generic toast.
        return Err(format!(
            "{AUTH_FAILED_MARKER}: authentication failed for {}@{}",
            conn.user, conn.host
        ));
    }
    eprintln!("[sftp] authenticated, opening sftp subsystem…");

    let channel = handle.channel_open_session().await.map_err(|e| {
        eprintln!("[sftp] channel error: {e}");
        format!("channel error: {e}")
    })?;
    channel.request_subsystem(true, "sftp").await.map_err(|e| {
        eprintln!("[sftp] sftp subsystem error: {e}");
        format!("sftp subsystem error: {e}")
    })?;
    let sftp = SftpSession::new(channel.into_stream()).await.map_err(|e| {
        eprintln!("[sftp] sftp init error: {e}");
        format!("sftp init error: {e}")
    })?;
    eprintln!("[sftp] session ready for '{}'", conn.id);

    Ok(RemoteSession {
        _handle: handle,
        sftp,
    })
}

// The pooled session for `conn_id` if it's still alive; a dropped session (SSH disconnect, timeout,
// server restart) is evicted so the caller reconnects. is_closed() is a cheap local check — no round
// trip — so this runs on every operation without cost. This is the reconnect mechanism: the next use
// after a drop transparently opens a fresh session.
async fn live_pooled(conn_id: &str) -> Option<Arc<RemoteSession>> {
    let mut pool = pool().lock().await;
    match pool.get(conn_id) {
        Some(session) if session._handle.is_closed() => {
            eprintln!("[sftp] pooled session for '{conn_id}' is dead — reconnecting");
            pool.remove(conn_id);
            None
        }
        Some(session) => Some(session.clone()),
        None => None,
    }
}

// Get the pooled session for `conn_id`, connecting (and caching) on first use. Concurrent callers
// for the same connection share one connect via a per-connection lock (double-checked against the
// pool), so a burst of simultaneous reads opens exactly one SSH session. A dropped session is
// detected (live_pooled) and reconnected.
async fn session_for(app: &AppHandle, conn_id: &str) -> Result<Arc<RemoteSession>, String> {
    // Fast path: already connected and alive.
    if let Some(session) = live_pooled(conn_id).await {
        eprintln!("[sftp] reusing pooled session for '{conn_id}'");
        return Ok(session);
    }

    // Serialize connects for this connection id (short global lock just to fetch/create its guard).
    let guard = {
        let mut locks = connect_locks().lock().await;
        locks
            .entry(conn_id.to_string())
            .or_insert_with(|| Arc::new(Mutex::new(())))
            .clone()
    };
    let _connecting = guard.lock().await;

    // Re-check: another task may have connected while we waited on the guard.
    if let Some(session) = live_pooled(conn_id).await {
        eprintln!("[sftp] reusing session opened by a concurrent read for '{conn_id}'");
        return Ok(session);
    }

    let conn = load_connections(app)
        .into_iter()
        .find(|c| c.id == conn_id)
        .ok_or_else(|| {
            eprintln!("[sftp] unknown connection '{conn_id}' (not in connections.toml)");
            format!("unknown connection '{conn_id}'")
        })?;
    let session = Arc::new(open_session(&conn).await?);
    pool()
        .lock()
        .await
        .insert(conn_id.to_string(), session.clone());
    Ok(session)
}

// Where a path points: the local filesystem, or a remote host's absolute path.
pub enum Target {
    Local(String),
    Remote { conn: String, path: String },
}

// Split a raw path into a local or remote target. `sftp://<conn>/abs/path` → Remote; the remote
// path keeps its leading slash (defaulting to "/" when only the connection is given).
pub fn resolve(raw: &str) -> Target {
    match raw.strip_prefix(SFTP_SCHEME) {
        Some(rest) => {
            let (conn, path) = match rest.find('/') {
                Some(i) => (&rest[..i], &rest[i..]),
                None => (rest, "/"),
            };
            let path = if path.is_empty() { "/" } else { path };
            Target::Remote {
                conn: conn.to_string(),
                path: path.to_string(),
            }
        }
        None => Target::Local(raw.to_string()),
    }
}

// Re-assemble the `sftp://<conn>/path` URL the frontend uses to navigate/refetch a remote entry.
fn remote_url(conn: &str, path: &str) -> String {
    let sep = if path.starts_with('/') { "" } else { "/" };
    format!("{SFTP_SCHEME}{conn}{sep}{path}")
}

// List a remote directory over SFTP, mapping each entry to the app's DirEntry model.
pub async fn read_dir(app: &AppHandle, conn: &str, path: &str) -> Result<Vec<DirEntry>, String> {
    eprintln!("[sftp] read_dir '{conn}':{path}");
    let session = session_for(app, conn).await?;
    let entries = session.sftp.read_dir(path).await.map_err(|e| {
        eprintln!("[sftp] read_dir failed for '{conn}':{path}: {e}");
        format!("read_dir failed: {e}")
    })?;

    let base = path.trim_end_matches('/');
    let mut result = Vec::new();
    for entry in entries {
        let name = entry.file_name();
        let meta = entry.metadata();
        let child = format!("{base}/{name}");
        result.push(remote_dir_entry(
            name,
            remote_url(conn, &child),
            meta.size.unwrap_or(0),
            entry.file_type().is_dir(),
            meta.mtime.unwrap_or(0) as u64,
            meta.atime.unwrap_or(0) as u64,
        ));
    }
    eprintln!("[sftp] read_dir '{conn}':{path} → {} entries", result.len());
    Ok(result)
}

// Recursively sum the byte size of every file under a remote directory (the SFTP equivalent of
// dir_size_core). Walked iteratively over SFTP — one round trip per subdirectory, so it's only used
// on demand (the Properties panel), never for the whole listing.
pub async fn dir_size(app: &AppHandle, conn: &str, path: &str) -> Result<u64, String> {
    let session = session_for(app, conn).await?;
    let mut total: u64 = 0;
    let mut stack = vec![path.to_string()];
    while let Some(dir) = stack.pop() {
        let entries = session
            .sftp
            .read_dir(&dir)
            .await
            .map_err(|e| format!("read_dir failed: {e}"))?;
        for entry in entries {
            if entry.file_type().is_dir() {
                stack.push(format!(
                    "{}/{}",
                    dir.trim_end_matches('/'),
                    entry.file_name()
                ));
            } else {
                total += entry.metadata().size.unwrap_or(0);
            }
        }
    }
    Ok(total)
}

// Overwrite a remote text file with `content` (create/truncate). Backs saving an edited remote
// markdown file back to the server (SSH_PLAN.md phase 4 — in-app editor save-back).
pub async fn write_text(
    app: &AppHandle,
    conn: &str,
    path: &str,
    content: &str,
) -> Result<(), String> {
    use tokio::io::AsyncWriteExt;
    let session = session_for(app, conn).await?;
    let mut file = session
        .sftp
        .create(path.to_string())
        .await
        .map_err(|e| format!("create failed: {e}"))?;
    file.write_all(content.as_bytes())
        .await
        .map_err(|e| format!("write failed: {e}"))?;
    file.flush()
        .await
        .map_err(|e| format!("flush failed: {e}"))?;
    file.shutdown().await.ok();
    Ok(())
}

// Metadata for a single remote entry.
pub async fn stat(app: &AppHandle, conn: &str, path: &str) -> Result<DirEntry, String> {
    let session = session_for(app, conn).await?;
    let meta = session
        .sftp
        .metadata(path)
        .await
        .map_err(|e| format!("stat failed: {e}"))?;
    let name = path
        .trim_end_matches('/')
        .rsplit('/')
        .next()
        .unwrap_or(path)
        .to_string();
    Ok(remote_dir_entry(
        name,
        remote_url(conn, path),
        meta.size.unwrap_or(0),
        meta.is_dir(),
        meta.mtime.unwrap_or(0) as u64,
        meta.atime.unwrap_or(0) as u64,
    ))
}

// Local cache path a remote file downloads to: `<cache>/sftp/<conn>/<remote path>`. Cleared by the
// Storage settings "Clear cache" button (it wipes the whole cache dir).
fn cache_path_for(app: &AppHandle, conn: &str, path: &str) -> Result<std::path::PathBuf, String> {
    let cache = app.path().app_cache_dir().map_err(|e| e.to_string())?;
    let mut local = cache.join("sftp").join(conn);
    // The names come from the server: none may lead out of the cache.
    for name in path.split('/').filter(|name| !name.is_empty()) {
        local.push(safe_child_name(name)?);
    }
    Ok(local)
}

// Delete the SFTP cache subdir (materialized remote files + ssh .command scripts). Best-effort,
// called on app exit so downloaded remote files don't linger across sessions. Thumbnails and other
// caches are left alone. See SSH_PLAN.md phase 4.
pub fn clear_cache(app: &AppHandle) {
    if let Ok(cache) = app.path().app_cache_dir() {
        let _ = std::fs::remove_dir_all(cache.join("sftp"));
    }
}

// Download a remote file to the local cache and return its local path, so the existing local open /
// preview paths can use it. Read-only: edits to the local copy are NOT pushed back (phase 3a). If a
// cached copy already matches the remote size it's reused (no re-download); a size mismatch (the
// remote changed) re-downloads. See SSH_PLAN.md.
pub async fn download(app: &AppHandle, conn: &str, path: &str) -> Result<String, String> {
    let session = session_for(app, conn).await?;
    let local = cache_path_for(app, conn, path)?;

    let remote_size = session
        .sftp
        .metadata(path)
        .await
        .map_err(|e| format!("stat failed: {e}"))?
        .size
        .unwrap_or(0);
    if let Ok(meta) = std::fs::metadata(&local) {
        if meta.len() == remote_size {
            eprintln!("[sftp] cache hit for '{conn}':{path}");
            return Ok(local.to_string_lossy().into_owned());
        }
    }

    eprintln!("[sftp] downloading '{conn}':{path} ({remote_size} bytes)");
    if let Some(parent) = local.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    // Opening/preview download reports no progress (the caller shows its own spinner).
    let noop = |_done: u64, _total: u64| {};
    let prog = ProgressState {
        done: AtomicU64::new(0),
        total: remote_size,
        report: &noop,
        cancel: &CancelFlag::default(),
        chunk: CHUNK_LARGE,
    };
    let mut overwrite = tokio::fs::OpenOptions::new();
    overwrite.write(true).create(true).truncate(true);
    stream_from_remote(&session.sftp, path, &local, &overwrite, &prog).await?;
    Ok(local.to_string_lossy().into_owned())
}

// Download a remote file to the cache; returns the local path to open/preview. See `download`.
#[tauri::command]
pub async fn sftp_download(app: AppHandle, conn: String, path: String) -> Result<String, String> {
    download(&app, &conn, &path).await
}

// The connection's login directory as a `sftp://<conn>/home` URL — where `ssh` drops you. SFTP's
// "." canonicalizes to the login dir, so opening a connection lands on the user's home (e.g.
// /root) instead of the filesystem root, matching the shell.
pub async fn home_url(app: &AppHandle, conn: &str) -> Result<String, String> {
    let session = session_for(app, conn).await?;
    let home = session.sftp.canonicalize(".").await.map_err(|e| {
        eprintln!("[sftp] home lookup failed for '{conn}': {e}");
        format!("home lookup failed: {e}")
    })?;
    eprintln!("[sftp] home for '{conn}' = {home}");
    Ok(remote_url(conn, &home))
}

// Resolve a connection's home directory (see home_url). Called when a connection is opened so the
// first view is the login dir, like `ssh`.
#[tauri::command]
pub async fn sftp_home(app: AppHandle, conn: String) -> Result<String, String> {
    home_url(&app, &conn).await
}

// Create a uniquely-named "untitled folder" under a remote parent; returns its sftp:// URL (so the
// frontend can start an inline rename), mirroring the local create_folder behaviour.
pub async fn create_dir(app: &AppHandle, conn: &str, parent: &str) -> Result<String, String> {
    let session = session_for(app, conn).await?;
    let base = parent.trim_end_matches('/');
    let mut name = "untitled folder".to_string();
    let mut i = 2;
    loop {
        let candidate = format!("{base}/{name}");
        // metadata error ⇒ nothing there ⇒ free name.
        if session.sftp.metadata(&candidate).await.is_err() {
            session
                .sftp
                .create_dir(candidate.clone())
                .await
                .map_err(|e| format!("mkdir failed: {e}"))?;
            return Ok(remote_url(conn, &candidate));
        }
        name = format!("untitled folder {i}");
        i += 1;
    }
}

// Create a uniquely-named empty text file under a remote parent, mirroring the local operation.
pub async fn create_text_file(
    app: &AppHandle,
    conn: &str,
    parent: &str,
) -> Result<String, String> {
    let session = session_for(app, conn).await?;
    let base = parent.trim_end_matches('/');
    let mut suffix = 1;

    loop {
        let name = untitled_text_file_name(suffix);
        let candidate = format!("{base}/{name}");

        if session.sftp.metadata(&candidate).await.is_err() {
            let created = session
                .sftp
                .open_with_flags(
                    candidate.clone(),
                    OpenFlags::CREATE | OpenFlags::EXCLUDE | OpenFlags::WRITE,
                )
                .await;
            match created {
                Ok(_) => return Ok(remote_url(conn, &candidate)),
                Err(error) => {
                    if session.sftp.metadata(&candidate).await.is_ok() {
                        suffix += 1;
                        continue;
                    }
                    return Err(format!("create failed: {error}"));
                }
            }
        }
        suffix += 1;
    }
}

// Rename a remote entry in place within its parent.
pub async fn rename(app: &AppHandle, conn: &str, path: &str, new_name: &str) -> Result<(), String> {
    let session = session_for(app, conn).await?;
    let parent = path
        .trim_end_matches('/')
        .rsplit_once('/')
        .map_or("", |(p, _)| p);
    let dest = format!("{parent}/{new_name}");
    if session.sftp.metadata(&dest).await.is_ok() {
        return Err("An item with that name already exists".to_string());
    }
    session
        .sftp
        .rename(path.to_string(), dest)
        .await
        .map_err(|e| format!("rename failed: {e}"))
}

// Permanently remove a remote entry (SFTP has no trash). Directories are cleared recursively:
// gather the tree, delete files, then remove directories deepest-first.
pub async fn remove(app: &AppHandle, conn: &str, path: &str) -> Result<(), String> {
    let session = session_for(app, conn).await?;
    remove_tree(&session.sftp, path).await
}

async fn remove_tree(sftp: &SftpSession, path: &str) -> Result<(), String> {
    // Don't follow a link: deleting a link to a folder must remove the link, not empty the folder.
    let meta = sftp
        .symlink_metadata(path)
        .await
        .map_err(|e| format!("stat failed: {e}"))?;

    if !meta.is_dir() {
        return sftp
            .remove_file(path.to_string())
            .await
            .map_err(|e| format!("delete failed: {e}"));
    }

    // DFS: discover dirs (parents before children), removing files as we go.
    let mut discovered: Vec<String> = Vec::new();
    let mut stack = vec![path.to_string()];
    while let Some(dir) = stack.pop() {
        for entry in sftp
            .read_dir(&dir)
            .await
            .map_err(|e| format!("read_dir failed: {e}"))?
        {
            let child = format!("{}/{}", dir.trim_end_matches('/'), entry.file_name());
            if entry.file_type().is_dir() {
                stack.push(child);
            } else {
                sftp
                    .remove_file(child)
                    .await
                    .map_err(|e| format!("delete failed: {e}"))?;
            }
        }
        discovered.push(dir);
    }
    // Deepest-first: children were discovered after their parents, so reverse.
    for dir in discovered.into_iter().rev() {
        sftp
            .remove_dir(dir)
            .await
            .map_err(|e| format!("delete failed: {e}"))?;
    }
    Ok(())
}

// ── Transfers across the local/remote boundary (SSH_PLAN.md phase 3c) ──────────────────────────
// A boxed future alias so the recursive tree walkers below can call themselves (async fns can't
// recurse directly).
type Transfer<'a> = Pin<Box<dyn Future<Output = Result<(), String>> + Send + 'a>>;

// Last path segment of a local or sftp path.
fn base_name(path: &str) -> String {
    path.trim_end_matches('/')
        .rsplit('/')
        .next()
        .unwrap_or(path)
        .to_string()
}

// Split "name.ext" into ("name", ".ext"); no extension → (name, ""). Used for collision renames.
fn split_name(name: &str) -> (&str, &str) {
    match name.rfind('.') {
        Some(i) if i > 0 => (&name[..i], &name[i..]),
        _ => (name, ""),
    }
}

// True if either endpoint is remote — i.e. the transfer must go through SFTP, not the local core.
pub fn involves_remote(source: &str, dest_dir: &str) -> bool {
    matches!(resolve(source), Target::Remote { .. })
        || matches!(resolve(dest_dir), Target::Remote { .. })
}

// A non-colliding destination path under a remote dir, appending " (n)" before the extension.
// A broken link takes its name too.
async fn unique_remote(sftp: &SftpSession, dir: &str, name: &str) -> Result<String, String> {
    let base = dir.trim_end_matches('/');
    let (stem, ext) = split_name(name);
    let mut candidate = format!("{base}/{name}");
    let mut i = 1;
    while sftp.symlink_metadata(&candidate).await.is_ok() {
        i += 1;
        candidate = format!("{base}/{stem} ({i}){ext}");
    }
    Ok(candidate)
}

// A non-colliding destination path under a local dir (same scheme as unique_remote).
fn unique_local(dir: &str, name: &str) -> PathBuf {
    let base = Path::new(dir);
    let (stem, ext) = split_name(name);
    let mut candidate = base.join(name);
    let mut i = 1;
    while super::fs::name_is_taken(&candidate) {
        i += 1;
        candidate = base.join(format!("{stem} ({i}){ext}"));
    }
    candidate
}

// Shared transfer progress: running byte count, the precomputed grand total, and a throttled sink
// that pushes (done, total) to the frontend. Threaded (by ref) through the recursive tree walkers.
struct ProgressState<'a> {
    done: AtomicU64,
    total: u64,
    report: &'a (dyn Fn(u64, u64) + Send + Sync),
    cancel: &'a CancelFlag,
    // Bytes per read and write (see CHUNK_LARGE).
    chunk: usize,
}

// Each piece waits for the server's answer before the next one, so on a distant server the size of
// the piece decides the speed. The large one is the most OpenSSH takes in one message.
const CHUNK_LARGE: usize = 255 * 1024;
// For writing to other servers, which may refuse larger messages. Reading is always safe: a server
// answers with less when it can't send as much.
const CHUNK_SMALL: usize = 64 * 1024;

// The piece size for writing to a server. Only OpenSSH and servers that follow it closely answer its
// disk space request.
async fn write_chunk(sftp: &SftpSession, dir: &str) -> usize {
    match sftp.fs_info(dir).await {
        Ok(Some(_)) => CHUNK_LARGE,
        _ => CHUNK_SMALL,
    }
}

// How soon a cancel is noticed while the network doesn't answer.
const CANCEL_POLL: Duration = Duration::from_millis(200);

// Run one step of a transfer, or give it up as soon as the user cancels: a stalled network must not
// block the cancel. A late answer to an abandoned request is ignored by the session.
async fn or_cancelled<T>(
    cancel: &CancelFlag,
    step: impl Future<Output = Result<T, String>>,
) -> Result<T, String> {
    let cancelled = async {
        while !cancel.is_cancelled() {
            tokio::time::sleep(CANCEL_POLL).await;
        }
    };
    tokio::select! {
        biased;
        () = cancelled => Err(TRANSFER_CANCELLED.to_string()),
        result = step => result,
    }
}

fn ensure_not_cancelled(cancel: &CancelFlag) -> Result<(), String> {
    if cancel.is_cancelled() {
        return Err(TRANSFER_CANCELLED.to_string());
    }
    Ok(())
}

// What the tree walkers below carry from item to item.
#[derive(Clone, Copy)]
struct Walk<'a> {
    prog: &'a ProgressState<'a>,
    links: &'a Links,
    // Folders between the copied folder and the current item; None for the copied item itself.
    depth: Option<usize>,
}

impl<'a> Walk<'a> {
    fn new(prog: &'a ProgressState<'a>, links: &'a Links) -> Self {
        Walk {
            prog,
            links,
            depth: None,
        }
    }

    fn child(self) -> Self {
        Walk {
            depth: Some(self.depth.map_or(0, |depth| depth + 1)),
            ..self
        }
    }
}

// Emit at most one update per ~1 MB (plus the caller's final flush) so a big file animates the bar
// without flooding the IPC channel with thousands of tiny messages.
const PROGRESS_STEP: u64 = 1 << 20;

// Copy reader → writer in fixed chunks, tallying bytes into `prog` and reporting on the step. The
// heart of every transfer: bounded memory (one buffer) regardless of file size.
async fn copy_stream<R, W>(
    reader: &mut R,
    writer: &mut W,
    prog: &ProgressState<'_>,
) -> Result<(), String>
where
    R: tokio::io::AsyncRead + Unpin,
    W: tokio::io::AsyncWrite + Unpin,
{
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    let mut buf = vec![0u8; prog.chunk];
    let mut since_report: u64 = 0;
    loop {
        let n = or_cancelled(prog.cancel, async {
            let read = reader.read(&mut buf).await;
            read.map_err(|e| format!("read failed: {e}"))
        })
        .await?;
        if n == 0 {
            break;
        }
        or_cancelled(prog.cancel, async {
            let written = writer.write_all(&buf[..n]).await;
            written.map_err(|e| format!("write failed: {e}"))
        })
        .await?;
        let done = prog.done.fetch_add(n as u64, Ordering::Relaxed) + n as u64;
        since_report += n as u64;
        if since_report >= PROGRESS_STEP {
            since_report = 0;
            (prog.report)(done, prog.total);
        }
    }
    Ok(())
}

// Open a new remote file. An existing item is an error: nothing is overwritten, and nothing is
// written through a link.
async fn create_remote_file(
    sftp: &SftpSession,
    path: String,
) -> Result<russh_sftp::client::fs::File, String> {
    sftp.open_with_flags(
        path.clone(),
        OpenFlags::CREATE | OpenFlags::EXCLUDE | OpenFlags::WRITE,
    )
    .await
    .map_err(|e| format!("could not create {path}: {e}"))
}

// Stream a local file up to a new remote path (chunked).
async fn stream_to_remote(
    sftp: &SftpSession,
    local: &Path,
    remote: String,
    prog: &ProgressState<'_>,
) -> Result<(), String> {
    use tokio::io::AsyncWriteExt;
    let mut src = tokio::fs::File::open(local)
        .await
        .map_err(|e| format!("{}: {e}", local.display()))?;
    let mut dst = create_remote_file(sftp, remote).await?;
    copy_stream(&mut src, &mut dst, prog).await?;
    dst.shutdown()
        .await
        .map_err(|e| format!("upload flush failed: {e}"))?;
    Ok(())
}

// Stream a remote file down to a local path, opened with `options` (chunked).
async fn stream_from_remote(
    sftp: &SftpSession,
    remote: &str,
    local: &Path,
    options: &tokio::fs::OpenOptions,
    prog: &ProgressState<'_>,
) -> Result<(), String> {
    use tokio::io::AsyncWriteExt;
    let mut src = sftp
        .open(remote)
        .await
        .map_err(|e| format!("open failed: {e}"))?;
    let mut dst = options
        .open(local)
        .await
        .map_err(|e| format!("{}: {e}", local.display()))?;
    copy_stream(&mut src, &mut dst, prog).await?;
    // tokio writes in the background: without this the last error (a full disk) would be lost.
    dst.flush().await.map_err(|e| format!("write failed: {e}"))
}

// Stream a remote file to a new remote path (reads via `src`, writes via `dst`; chunked).
async fn stream_remote_to_remote(
    src: &SftpSession,
    dst: &SftpSession,
    from: &str,
    to: String,
    prog: &ProgressState<'_>,
) -> Result<(), String> {
    use tokio::io::AsyncWriteExt;
    let mut reader = src
        .open(from)
        .await
        .map_err(|e| format!("open failed: {e}"))?;
    let mut writer = create_remote_file(dst, to).await?;
    copy_stream(&mut reader, &mut writer, prog).await?;
    writer
        .shutdown()
        .await
        .map_err(|e| format!("copy flush failed: {e}"))?;
    Ok(())
}

// Upload a local file/link/dir tree to a remote destination path.
fn upload<'a>(
    sftp: &'a SftpSession,
    local: PathBuf,
    remote: String,
    walk: Walk<'a>,
) -> Transfer<'a> {
    Box::pin(async move {
        ensure_not_cancelled(walk.prog.cancel)?;
        let fail = |e: std::io::Error| format!("{}: {e}", local.display());
        let meta = std::fs::symlink_metadata(&local).map_err(fail)?;
        if meta.is_symlink() {
            let target = read_local_link(&local)?;
            walk.links.create_remote(sftp, &remote, &target).await?;
            walk.links.count(walk.depth, &target);
            return Ok(());
        }
        if is_special(&meta) {
            return Err(format!("{}: {SPECIAL_FILE_ERROR}", local.display()));
        }
        if !meta.is_dir() {
            return stream_to_remote(sftp, &local, remote, walk.prog).await;
        }
        sftp.create_dir(remote.clone())
            .await
            .map_err(|e| format!("mkdir failed: {e}"))?;
        for entry in std::fs::read_dir(&local).map_err(fail)? {
            let entry = entry.map_err(fail)?;
            let child = format!(
                "{}/{}",
                remote.trim_end_matches('/'),
                entry.file_name().to_string_lossy()
            );
            upload(sftp, entry.path(), child, walk.child()).await?;
        }
        Ok(())
    })
}

// Download a remote file/link/dir tree to a local destination path. Everything is created new, so a
// server can't send a link and then write through it.
fn download_tree<'a>(
    sftp: &'a SftpSession,
    remote: String,
    local: PathBuf,
    walk: Walk<'a>,
) -> Transfer<'a> {
    Box::pin(async move {
        ensure_not_cancelled(walk.prog.cancel)?;
        let fail = |e: std::io::Error| format!("{}: {e}", local.display());
        let meta = sftp
            .symlink_metadata(&remote)
            .await
            .map_err(|e| format!("stat failed: {e}"))?;
        if meta.is_symlink() {
            let target = read_remote_link(sftp, &remote).await?;
            create_local_link(&local, &target).map_err(fail)?;
            walk.links.count(walk.depth, &target);
            return Ok(());
        }
        if links::is_special(&meta) {
            return Err(format!("{remote}: {SPECIAL_FILE_ERROR}"));
        }
        if !meta.is_dir() {
            let mut new_file = tokio::fs::OpenOptions::new();
            new_file.write(true).create_new(true);
            return stream_from_remote(sftp, &remote, &local, &new_file, walk.prog).await;
        }
        std::fs::create_dir(&local).map_err(fail)?;
        for entry in or_cancelled(walk.prog.cancel, list(sftp, &remote)).await? {
            let name = entry.file_name();
            let name = safe_child_name(&name)?;
            let child = format!("{}/{name}", remote.trim_end_matches('/'));
            download_tree(sftp, child, local.join(name), walk.child()).await?;
        }
        Ok(())
    })
}

async fn list(sftp: &SftpSession, dir: &str) -> Result<russh_sftp::client::fs::ReadDir, String> {
    sftp.read_dir(dir)
        .await
        .map_err(|e| format!("read_dir failed: {e}"))
}

async fn read_remote_link(sftp: &SftpSession, link: &str) -> Result<String, String> {
    sftp.read_link(link)
        .await
        .map_err(|e| format!("could not read the link {link}: {e}"))
}

// Copy a remote file/link/dir tree to another remote path (reads via `src`, writes via `dst`; they
// may be the same host). SFTP has no server-side copy, so bytes round-trip through the app.
fn remote_copy<'a>(
    src: &'a SftpSession,
    dst: &'a SftpSession,
    from: String,
    to: String,
    walk: Walk<'a>,
) -> Transfer<'a> {
    Box::pin(async move {
        ensure_not_cancelled(walk.prog.cancel)?;
        let meta = src
            .symlink_metadata(&from)
            .await
            .map_err(|e| format!("stat failed: {e}"))?;
        if meta.is_symlink() {
            let target = read_remote_link(src, &from).await?;
            walk.links.create_remote(dst, &to, &target).await?;
            walk.links.count(walk.depth, &target);
            return Ok(());
        }
        if links::is_special(&meta) {
            return Err(format!("{from}: {SPECIAL_FILE_ERROR}"));
        }
        if !meta.is_dir() {
            return stream_remote_to_remote(src, dst, &from, to, walk.prog).await;
        }
        dst.create_dir(to.clone())
            .await
            .map_err(|e| format!("mkdir failed: {e}"))?;
        for entry in or_cancelled(walk.prog.cancel, list(src, &from)).await? {
            // One server must not choose where we write on another.
            let name = entry.file_name();
            let name = safe_child_name(&name)?;
            let child_from = format!("{}/{name}", from.trim_end_matches('/'));
            let child_to = format!("{}/{name}", to.trim_end_matches('/'));
            remote_copy(src, dst, child_from, child_to, walk.child()).await?;
        }
        Ok(())
    })
}

// The three copies below work under a hidden temporary name next to the destination, renamed when the
// copy is complete, so a failure or a cancel never leaves half an item under the real name. Once it
// has its final name it is too late to cancel and the copy counts as done.

// Upload `local` to `to`.
async fn upload_item(
    sftp: &SftpSession,
    local: PathBuf,
    to: Destination<'_>,
    walk: Walk<'_>,
) -> Result<PlacedRemote, String> {
    let partial = remote_child(to.dir, &staging_name());
    let copied = upload(sftp, local.clone(), partial.clone(), walk).await;
    let source = Some(Source::Local(&local));
    finish_remote(sftp, copied, source, &partial, to, walk.prog.cancel).await
}

// Copy `from` on `src` to `to` on `dst`. `same_host` when both are the same connection.
async fn remote_copy_item(
    src: &SftpSession,
    dst: &SftpSession,
    from: String,
    to: Destination<'_>,
    same_host: bool,
    walk: Walk<'_>,
) -> Result<PlacedRemote, String> {
    let partial = remote_child(to.dir, &staging_name());
    let copied = remote_copy(src, dst, from.clone(), partial.clone(), walk).await;
    // On the same connection it was checked before copying.
    let source = (!same_host).then_some(Source::Remote(src, &from));
    finish_remote(dst, copied, source, &partial, to, walk.prog.cancel).await
}

// Download `remote` into the local folder `dir`; `policy` decides what happens if `name` is taken.
// The temporary copy removes itself on any failure (see Staging).
async fn download_item(
    sftp: &SftpSession,
    remote: String,
    dir: &str,
    name: &str,
    policy: &ConflictPolicy<'_>,
    walk: Walk<'_>,
) -> Result<Placed, String> {
    if policy.choice() == OnConflict::Fail && super::fs::name_is_taken(&Path::new(dir).join(name)) {
        return Err(NAME_TAKEN.to_string());
    }
    let mut staging = Staging::new(Path::new(dir));
    let partial = staging.path.to_string_lossy().into_owned();
    // The user knows the item by its own name, not by the temporary one.
    download_tree(sftp, remote.clone(), staging.path.clone(), walk)
        .await
        .map_err(|e| e.replace(&partial, name))?;
    if policy.choice() == OnConflict::Replace {
        ensure_source_survives(Source::Remote(sftp, &remote), &partial, dir, name).await?;
    }
    ensure_not_cancelled(walk.prog.cancel)?;
    let placed = match policy {
        ConflictPolicy::KeepBoth => staging.place_as(|| unique_local(dir, name)).map(Placed::from),
        _ => place(policy, Path::new(dir), name.as_ref(), &mut |dest| {
            staging.place_at(dest)
        }),
    };
    placed.map_err(|e| match e.to_string() {
        marker if marker == NAME_TAKEN => marker,
        error => format!("{name}: {error}"),
    })
}

fn remote_child(dir: &str, name: &str) -> String {
    format!("{}/{name}", dir.trim_end_matches('/'))
}

// Give a complete remote copy its final name, or remove what a failed one left. `source` is given
// when it is still to be checked that replacing doesn't destroy it.
async fn finish_remote(
    sftp: &SftpSession,
    copied: Result<(), String>,
    source: Option<Source<'_>>,
    partial: &str,
    to: Destination<'_>,
    cancel: &CancelFlag,
) -> Result<PlacedRemote, String> {
    let placed = async {
        copied?;
        if let (OnConflict::Replace, Some(source)) = (to.on_conflict, source) {
            ensure_source_survives(source, partial, to.dir, to.name).await?;
        }
        ensure_not_cancelled(cancel)?;
        place_remote(sftp, partial, to).await
    };
    let error = match placed.await {
        Ok(placed) => return Ok(placed),
        Err(error) => error,
    };
    if let Err(cleanup) = discard_remote(sftp, partial).await {
        eprintln!("[sftp] could not remove {partial}: {cleanup}");
        let reason = if error == TRANSFER_CANCELLED {
            "cancelled".to_string()
        } else {
            error.replace(partial, to.name)
        };
        return Err(format!(
            "{reason}. An incomplete copy may remain on the server: {partial}"
        ));
    }
    Err(error.replace(partial, to.name))
}

// Remove our own temporary copy, if it was created at all.
async fn discard_remote(sftp: &SftpSession, partial: &str) -> Result<(), String> {
    match sftp.symlink_metadata(partial).await {
        Ok(_) => remove_tree(sftp, partial).await,
        Err(SftpError::Status(status)) if status.status_code == StatusCode::NoSuchFile => Ok(()),
        Err(e) => Err(e.to_string()),
    }
}

// Total byte size of a local file or directory tree (for transfer progress). Links count as 0.
fn local_tree_size(path: &Path) -> u64 {
    match std::fs::symlink_metadata(path) {
        Ok(meta) if meta.is_dir() => std::fs::read_dir(path)
            .map(|entries| {
                entries
                    .flatten()
                    .map(|entry| local_tree_size(&entry.path()))
                    .sum()
            })
            .unwrap_or(0),
        Ok(meta) if meta.is_file() => meta.len(),
        _ => 0,
    }
}

// Total byte size of a remote file or directory tree (a file's own size, else a recursive walk over
// the given session). Links count as 0, like in the copy. Errors count as 0 — this only feeds the
// progress-bar estimate.
async fn remote_tree_size(sftp: &SftpSession, path: &str) -> u64 {
    match sftp.symlink_metadata(path).await {
        Ok(meta) if meta.is_symlink() => return 0,
        Ok(meta) if !meta.is_dir() => return meta.size.unwrap_or(0),
        Ok(_) => {}
        Err(_) => return 0,
    }
    let mut total = 0u64;
    let mut stack = vec![path.to_string()];
    while let Some(dir) = stack.pop() {
        let Ok(entries) = sftp.read_dir(&dir).await else {
            continue;
        };
        for entry in entries {
            let kind = entry.file_type();
            if kind.is_dir() {
                stack.push(format!(
                    "{}/{}",
                    dir.trim_end_matches('/'),
                    entry.file_name()
                ));
            } else if !kind.is_symlink() {
                total += entry.metadata().size.unwrap_or(0);
            }
        }
    }
    total
}

// The folder names of a remote path, with ".", ".." and repeated slashes resolved. Compared as a
// list, so "/a/foo" is not taken for a parent of "/a/foobar".
fn remote_parts(path: &str) -> Vec<&str> {
    let mut parts = Vec::new();
    for part in path.split('/') {
        match part {
            "" | "." => {}
            ".." => {
                parts.pop();
            }
            name => parts.push(name),
        }
    }
    parts
}

// Whether `dest_dir` is `source` or lies inside it, on the same host.
fn is_inside_remote(source: &str, dest_dir: &str) -> bool {
    remote_parts(dest_dir).starts_with(&remote_parts(source))
}

// Whether `source` already lies directly in `dest_dir`, on the same host.
fn is_in_remote_dir(source: &str, dest_dir: &str) -> bool {
    remote_parts(source)
        .split_last()
        .is_some_and(|(_, parent)| parent == remote_parts(dest_dir))
}

// Copy (or move, when `is_move`) `source` into `dest_dir` across the local/remote boundary. Returns
// the final destination path (a local path or a `sftp://` URL) and how many links may not work there.
// At least one endpoint is remote — pure local↔local is handled by the local core in fs.rs.
pub async fn transfer(
    app: &AppHandle,
    source: &str,
    dest_dir: &str,
    is_move: bool,
    policy: &ConflictPolicy<'_>,
    report: &(dyn Fn(u64, u64) + Send + Sync),
    cancel: &CancelFlag,
) -> Result<TransferOutcome, String> {
    let name = base_name(source);
    let to_server = |dir| Destination {
        dir,
        name: &name,
        on_conflict: policy.choice(),
    };
    // The outcome of placing an item on the server `conn`.
    let on_server = |conn: &str, placed: PlacedRemote, outside_links: u64| TransferOutcome {
        dest: remote_url(conn, &placed.dest),
        outside_links,
        replaced_in_trash: None,
        leftover: placed.leftover.map(|path| remote_url(conn, &path)),
    };
    match (resolve(source), resolve(dest_dir)) {
        // Local → remote: upload.
        (Target::Local(local), Target::Remote { conn, path }) => {
            let session = or_cancelled(cancel, session_for(app, &conn)).await?;
            let to = to_server(&path);
            or_cancelled(cancel, conflict::check(&session.sftp, None, to)).await?;
            eprintln!("[sftp] upload {local} → '{conn}':{path}");
            let source_path = PathBuf::from(&local);
            // Off the async threads: a big folder takes a while to measure.
            let size = tokio::task::spawn_blocking(move || local_tree_size(&source_path));
            let total = or_cancelled(cancel, async { size.await.map_err(|e| e.to_string()) }).await?;
            let prog = ProgressState {
                done: AtomicU64::new(0),
                total,
                report,
                cancel,
                chunk: write_chunk(&session.sftp, &path).await,
            };
            let links = Links::new(false);
            let walk = Walk::new(&prog, &links);
            let placed = upload_item(&session.sftp, PathBuf::from(&local), to, walk).await?;
            report(total, total);
            if is_move {
                remove_item(Path::new(&local)).map_err(|e| e.to_string())?;
            }
            Ok(on_server(&conn, placed, links.outside()))
        }
        // Remote → local: download.
        (Target::Remote { conn, path }, Target::Local(local_dir)) => {
            let session = or_cancelled(cancel, session_for(app, &conn)).await?;
            let name = safe_child_name(&name)?;
            eprintln!("[sftp] download '{conn}':{path} → {local_dir}");
            let size = remote_tree_size(&session.sftp, &path);
            let total = or_cancelled(cancel, async { Ok(size.await) }).await?;
            let prog = ProgressState {
                done: AtomicU64::new(0),
                total,
                report,
                cancel,
                chunk: CHUNK_LARGE,
            };
            let links = Links::new(false);
            let walk = Walk::new(&prog, &links);
            let sftp = &session.sftp;
            let placed =
                download_item(sftp, path.clone(), &local_dir, name, policy, walk).await?;
            report(total, total);
            if is_move {
                remove(app, &conn, &path).await?;
            }
            Ok(TransferOutcome {
                outside_links: links.outside(),
                ..placed.into()
            })
        }
        // Remote → remote: server-side rename when moving within one host, else byte round-trip.
        (Target::Remote { conn: sc, path: sp }, Target::Remote { conn: dc, path: dp }) => {
            // Same rules as the local core (fs.rs): never a folder inside itself, and moving an
            // item to the folder it is already in changes nothing.
            if sc == dc && is_inside_remote(&sp, &dp) {
                return Err(super::fs::COPY_INTO_SELF.to_string());
            }
            if is_move && sc == dc && is_in_remote_dir(&sp, &dp) {
                report(1, 1);
                return Ok(source.to_string().into());
            }
            let src = or_cancelled(cancel, session_for(app, &sc)).await?;
            let dst = or_cancelled(cancel, session_for(app, &dc)).await?;
            let to = to_server(&dp);
            let same_host_source = (sc == dc).then_some(sp.as_str());
            or_cancelled(cancel, conflict::check(&dst.sftp, same_host_source, to)).await?;
            if is_move && sc == dc {
                ensure_not_cancelled(cancel)?;
                eprintln!("[sftp] move '{sc}':{sp} → {dp}");
                let placed = place_remote(&dst.sftp, &sp, to).await?;
                report(1, 1); // instant server-side rename — no bytes moved
                return Ok(on_server(&dc, placed, 0));
            }
            eprintln!("[sftp] copy '{sc}':{sp} → '{dc}':{dp}");
            let size = remote_tree_size(&src.sftp, &sp);
            let total = or_cancelled(cancel, async { Ok(size.await) }).await?;
            let prog = ProgressState {
                done: AtomicU64::new(0),
                total,
                report,
                cancel,
                chunk: write_chunk(&dst.sftp, &dp).await,
            };
            let links = Links::new(sc == dc);
            let walk = Walk::new(&prog, &links);
            let (from, same_host) = (sp.clone(), sc == dc);
            let placed =
                remote_copy_item(&src.sftp, &dst.sftp, from, to, same_host, walk).await?;
            report(total, total);
            if is_move {
                remove(app, &sc, &sp).await?;
            }
            Ok(on_server(&dc, placed, links.outside()))
        }
        (Target::Local(_), Target::Local(_)) => {
            Err("local transfer must not route through sftp".to_string())
        }
    }
}

// The saved connections, for the sidebar's Network group. Mapped to ConnectionInfo so passwords
// never cross to the frontend.
#[tauri::command]
pub fn sftp_list_connections(app: AppHandle) -> Vec<ConnectionInfo> {
    load_connections(&app)
        .into_iter()
        .map(ConnectionInfo::from)
        .collect()
}

// Add (or replace by id) a connection, routing secrets to the OS keychain and persisting only the
// non-sensitive fields to connections.toml. Shared by the GUI command and the `sfb` CLI so both
// keep secrets out of the plaintext toml. On macOS an entered secret goes to the keychain (an empty
// field leaves any existing entry intact, so editing without re-typing keeps it). On platforms
// without a keychain backend, secrets stay inline in the toml (phase-1 fallback).
pub fn add_connection_with_secrets(
    config_dir: &Path,
    connection: Connection,
) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        if let Some(secret) = connection.password.as_deref().filter(|s| !s.is_empty()) {
            keychain::set(&connection.id, FIELD_PASSWORD, secret)?;
        }
        if let Some(secret) = connection
            .key_passphrase
            .as_deref()
            .filter(|s| !s.is_empty())
        {
            keychain::set(&connection.id, FIELD_KEY_PASSPHRASE, secret)?;
        }
        let stored = Connection {
            password: None,
            key_passphrase: None,
            ..connection
        };
        add_connection_to(config_dir, stored).map(|_replaced| ())
    }
    #[cfg(not(target_os = "macos"))]
    {
        add_connection_to(config_dir, connection).map(|_replaced| ())
    }
}

#[tauri::command]
pub fn sftp_add_connection(app: AppHandle, connection: Connection) -> Result<(), String> {
    let dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
    add_connection_with_secrets(&dir, connection)
}

// Remove a saved connection and its keychain secrets. Backs the sidebar's "Delete connection".
#[tauri::command]
pub fn sftp_remove_connection(app: AppHandle, id: String) -> Result<(), String> {
    let dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
    keychain::delete(&id, FIELD_PASSWORD);
    keychain::delete(&id, FIELD_KEY_PASSPHRASE);
    remove_connection_from(&dir, &id).map(|_removed| ())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn remote_folder_inside_itself_is_detected() {
        assert!(is_inside_remote("/a/foo", "/a/foo"));
        assert!(is_inside_remote("/a/foo/", "/a//foo/./inner"));
        assert!(is_inside_remote("/a/foo", "/a/bar/../foo/inner"));
        assert!(!is_inside_remote("/a/foo", "/a/foobar"));
        assert!(!is_inside_remote("/a/foo", "/a"));
    }

    #[test]
    fn remote_parent_folder_is_detected() {
        assert!(is_in_remote_dir("/a/foo", "/a/"));
        assert!(is_in_remote_dir("/foo", "/"));
        assert!(!is_in_remote_dir("/a/foo", "/"));
        assert!(!is_in_remote_dir("/", "/"));
    }
}
