// Cancelling a running copy or move from the UI.

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use serde::Serialize;
use tauri::State;

use super::conflict::Placed;

// Marker returned when the user cancelled the operation. The frontend matches it so a cancel is
// not reported as a failure.
pub(crate) const TRANSFER_CANCELLED: &str = "TRANSFER_CANCELLED";

// What a finished copy or move tells the frontend.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TransferOutcome {
    // The final path, which differs from the asked one when the name was taken.
    pub dest: String,
    // Copied links that point to something not copied with them. Only counted for servers.
    pub(crate) outside_links: u64,
    // Real path in the Trash of the item this one replaced, when there was one and it is known.
    pub replaced_in_trash: Option<String>,
    // What is left on a server of the item this one replaced, when it couldn't be deleted completely.
    pub(crate) leftover: Option<String>,
}

impl From<String> for TransferOutcome {
    fn from(dest: String) -> Self {
        TransferOutcome {
            dest,
            outside_links: 0,
            replaced_in_trash: None,
            leftover: None,
        }
    }
}

impl From<Placed> for TransferOutcome {
    fn from(placed: Placed) -> Self {
        let text = |path: PathBuf| path.to_string_lossy().into_owned();
        TransferOutcome {
            dest: text(placed.dest),
            outside_links: 0,
            replaced_in_trash: placed.replaced_in_trash.map(text),
            leftover: None,
        }
    }
}

// Set once by the UI, read by the copy engine while it works.
#[derive(Clone, Default)]
pub struct CancelFlag(Arc<AtomicBool>);

impl CancelFlag {
    pub(crate) fn cancel(&self) {
        self.0.store(true, Ordering::Relaxed);
    }

    pub(crate) fn is_cancelled(&self) -> bool {
        self.0.load(Ordering::Relaxed)
    }
}

type Flags = Arc<Mutex<HashMap<String, CancelFlag>>>;

// Flags of the transfers that can be cancelled, by the id the frontend gave them.
#[derive(Default)]
pub struct Transfers(Flags);

// A running transfer. Forgets its flag when dropped, however the transfer ends.
pub(crate) struct RunningTransfer {
    flags: Flags,
    id: Option<String>,
    pub(crate) flag: CancelFlag,
}

// The map stays usable after a panic elsewhere: it only holds independent flags.
fn lock(flags: &Flags) -> MutexGuard<'_, HashMap<String, CancelFlag>> {
    flags.lock().unwrap_or_else(PoisonError::into_inner)
}

impl Transfers {
    // Without an id the transfer simply can't be cancelled.
    pub(crate) fn begin(&self, id: Option<String>) -> RunningTransfer {
        let flag = match &id {
            Some(id) => lock(&self.0).entry(id.clone()).or_default().clone(),
            None => CancelFlag::default(),
        };
        RunningTransfer {
            flags: self.0.clone(),
            id,
            flag,
        }
    }

    // An unknown id is kept, because the commands run in parallel and the cancel can arrive before
    // the transfer it is meant for.
    pub(crate) fn cancel(&self, id: String) {
        lock(&self.0).entry(id).or_default().cancel();
    }
}

impl Drop for RunningTransfer {
    fn drop(&mut self) {
        if let Some(id) = &self.id {
            lock(&self.flags).remove(id);
        }
    }
}

// Ask a running copy or move to stop. It ends with TRANSFER_CANCELLED, or normally when it
// was already finishing.
#[tauri::command]
pub fn cancel_transfer(id: String, transfers: State<'_, Transfers>) {
    transfers.cancel(id);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cancel_reaches_only_its_transfer() {
        let transfers = Transfers::default();
        let first = transfers.begin(Some("first".into()));
        let second = transfers.begin(Some("second".into()));

        transfers.cancel("first".into());
        assert!(first.flag.is_cancelled());
        assert!(!second.flag.is_cancelled());
    }

    #[test]
    fn cancel_may_arrive_before_the_transfer() {
        let transfers = Transfers::default();
        transfers.cancel("early".into());
        assert!(transfers.begin(Some("early".into())).flag.is_cancelled());
    }

    #[test]
    fn a_finished_transfer_is_forgotten() {
        let transfers = Transfers::default();
        let running = transfers.begin(Some("id".into()));
        transfers.cancel("id".into());
        drop(running);
        assert!(!transfers.begin(Some("id".into())).flag.is_cancelled());
    }
}
