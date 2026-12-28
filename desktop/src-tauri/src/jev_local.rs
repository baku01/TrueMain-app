//! Who answers the Jev questions: TypeSafe's API (paid, with the player's key)
//! or OpenJev Verdict run in this process (`crates/jev-local`, free, offline
//! once downloaded). The choice lives in the app's config folder beside the
//! key; the model, ~610 MB, in its data folder, downloaded only on the
//! player's click in Settings.

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::Duration;

use crate::sync::MutexExt;
use jev_local::{LocalError, LocalJev, Ticket};
use serde::{Deserialize, Serialize};
use tauri::{Emitter, Manager};

const PROVIDER_FILE: &str = "jev-provider.json";
/// The model every local call is asked for, and the reply says answered: the
/// page's session cache is keyed by it, so a local read is never served for
/// a TypeSafe one, nor the other way round. `LOCAL_MODEL` in `app/utils/jev.ts`.
pub const LOCAL_MODEL: &str = "openjev-local";
/// The download's progress, every half second while it runs: `{ received, total }` in bytes.
pub const PROGRESS_EVENT: &str = "jev-local-progress";

#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum ProviderKind {
    #[default]
    Typesafe,
    Local,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Provider {
    pub kind: ProviderKind,
}

fn provider_path(identifier: &str) -> Option<PathBuf> {
    dirs::config_dir().map(|dir| dir.join(identifier).join(PROVIDER_FILE))
}

/// Only installations with no saved choice use the original TypeSafe setting.
/// A damaged or unreadable choice might be Local, so never infer consent.
pub fn read_provider(identifier: &str) -> Result<Provider, String> {
    let path = provider_path(identifier).ok_or("no config folder to read the Jev choice from")?;
    provider_from(std::fs::read(path))
}

fn provider_from(file: std::io::Result<Vec<u8>>) -> Result<Provider, String> {
    match file {
        Ok(bytes) => serde_json::from_slice(&bytes).map_err(|error| error.to_string()),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(Provider::default()),
        Err(error) => Err(error.to_string()),
    }
}

pub fn write_provider(identifier: &str, provider: &Provider) -> Result<(), String> {
    let path = provider_path(identifier).ok_or("no config folder to keep the Jev choice in")?;
    let bytes = serde_json::to_vec(provider).map_err(|error| error.to_string())?;
    crate::private_file::write(&path, &bytes).map_err(|error| error.to_string())
}

/// The engine, built on first use over the app's data folder, and whether a
/// download is running: one at a time.
#[derive(Default)]
pub struct LocalState {
    engine: OnceLock<Result<Arc<LocalJev>, String>>,
    downloading: AtomicBool,
    jobs: Mutex<Jobs>,
    pub queue: Arc<tokio::sync::Mutex<()>>,
}

#[derive(Default)]
struct Jobs {
    generation: u64,
    tickets: HashMap<String, Ticket>,
}

fn model_root(identifier: &str) -> Result<PathBuf, String> {
    Ok(dirs::data_local_dir()
        .ok_or("no data folder to keep the local Jev model in")?
        .join(identifier)
        .join("jev-local"))
}

impl LocalState {
    // A cancel can arrive before its async command starts. Keep that ticket
    // through its deadline, never a watermark that could cancel a newer ask.
    pub fn ticket(&self, id: String, generation: u64) -> Result<Ticket, String> {
        let mut jobs = self.jobs.lock_or_recover();
        if jobs.generation != generation {
            return Err(LocalError::Cancelled.to_string());
        }
        jobs.tickets.retain(|_, ticket| !ticket.expired());
        Ok(jobs.tickets
            .entry(id)
            .or_insert_with(|| Ticket::new(Duration::from_secs(120)))
            .clone())
    }

    pub fn invalidate(&self) {
        let mut jobs = self.jobs.lock_or_recover();
        jobs.generation += 1;
        for (_, ticket) in jobs.tickets.drain() {
            ticket.cancel();
        }
    }

    pub fn engine(&self, identifier: &str) -> Result<Arc<LocalJev>, String> {
        self.engine
            .get_or_init(|| {
                let root = model_root(identifier)?;
                LocalJev::new(root).map(Arc::new).map_err(|error| error.to_string())
            })
            .clone()
    }

    pub fn downloading(&self) -> bool {
        self.downloading.load(Ordering::SeqCst)
    }

    /// The engine if it was ever built, without building it.
    pub fn built(&self) -> Option<Arc<LocalJev>> {
        self.engine.get().and_then(|engine| engine.as_ref().ok().cloned())
    }
}

/// The local model's state for Settings: downloaded or not, its size, a download running.
#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct LocalStatus {
    pub generation: u64,
    pub installed: bool,
    pub teacher_installed: bool,
    pub downloading: bool,
    pub total_bytes: u64,
    /// What a download cut short left on disk, for Settings to offer deleting.
    pub leftover_bytes: u64,
    pub model: &'static str,
}

pub fn local_status(state: &LocalState, identifier: &str) -> LocalStatus {
    let generation = state.jobs.lock_or_recover().generation;
    let downloading = state.downloading();
    let (installed, leftover_bytes) = model_root(identifier)
        .map(|root| jev_local::inventory(&root, !downloading))
        .unwrap_or_default();
    LocalStatus {
        generation,
        installed,
        teacher_installed: crate::jev_teacher::installed(identifier),
        downloading,
        total_bytes: jev_local::total_bytes(),
        leftover_bytes,
        model: "OpenJev Verdict 1.4 (heman10x/rlcd-modernbert-151m)",
    }
}

#[derive(Clone, Serialize)]
struct Progress {
    received: u64,
    total: u64,
}

#[tauri::command]
pub async fn jev_local_status(app: tauri::AppHandle) -> Result<LocalStatus, String> {
    tokio::task::spawn_blocking(move || {
        local_status(&app.state::<LocalState>(), &app.config().identifier)
    })
    .await
    .map_err(|error| error.to_string())
}

/// Download the model, its progress sent as `PROGRESS_EVENT`; refused while
/// another download runs.
#[tauri::command]
pub async fn jev_local_download(app: tauri::AppHandle) -> Result<LocalStatus, String> {
    let identifier = app.config().identifier.clone();
    let state = app.state::<LocalState>();
    let engine = state.engine(&identifier)?;
    if state.downloading.swap(true, Ordering::SeqCst) {
        return Err("the local Jev model is already downloading".into());
    }
    let total = jev_local::total_bytes();
    let pull = tokio::task::spawn_blocking({
        let engine = engine.clone();
        move || engine.download()
    });
    tokio::pin!(pull);
    let result = loop {
        tokio::select! {
            done = &mut pull => break done,
            () = tokio::time::sleep(Duration::from_millis(500)) => {
                let _ = app.emit(PROGRESS_EVENT, Progress { received: engine.received_bytes(), total });
            }
        }
    };
    state.downloading.store(false, Ordering::SeqCst);
    result.map_err(|error| error.to_string())?.map_err(|error| error.to_string())?;
    let _ = app.emit(PROGRESS_EVENT, Progress { received: total, total });
    Ok(local_status(&state, &identifier))
}

/// Retire only the batch the page stopped waiting for.
#[tauri::command]
pub fn jev_local_cancel(app: tauri::AppHandle, request_id: String, generation: u64) {
    if let Ok(ticket) = app.state::<LocalState>().ticket(request_id, generation) {
        ticket.cancel();
        app.state::<crate::jev_teacher::State>().wake_download();
    }
}

/// Free the loaded weights off the main thread: an ask may hold the engine.
pub fn unload_later(state: &LocalState) {
    if let Some(engine) = state.built() {
        std::thread::spawn(move || engine.unload());
    }
}

/// Delete the downloaded model, or what a cut-short download left; refused while it downloads.
#[tauri::command]
pub async fn jev_local_remove(app: tauri::AppHandle) -> Result<LocalStatus, String> {
    let identifier = app.config().identifier.clone();
    let state = app.state::<LocalState>();
    if state.downloading() {
        return Err("the local Jev model is downloading".into());
    }
    state.invalidate();
    crate::jev_teacher::remove(&app).await?;
    tokio::task::spawn_blocking(move || {
        let state = app.state::<LocalState>();
        if let Some(engine) = state.built() {
            engine.remove().map_err(|error| error.to_string())?;
        } else {
            jev_local::remove_files(&model_root(&identifier)?).map_err(|error| error.to_string())?;
        }
        Ok(local_status(&state, &identifier))
    })
    .await
    .map_err(|error| error.to_string())?
}

/// What a local failure reads as to the page (`failureOf` in `jev-ask.ts`):
/// a refused request as Jev's own 400, so it is not asked again; a model not
/// downloaded as a message the page sends to Settings.
pub fn http_of(error: LocalError) -> crate::jev::JevError {
    match error {
        LocalError::Invalid(message) => crate::jev::JevError::Http(crate::jev::JevHttpError {
            status: 400,
            retry_after: None,
            message,
        }),
        other => crate::jev::JevError::Other(other.to_string()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_failed_provider_read_never_selects_the_paid_api() {
        use std::io::ErrorKind;
        assert!(provider_from(Ok(b"{".to_vec())).is_err());
        assert!(provider_from(Err(ErrorKind::PermissionDenied.into())).is_err());
        assert_eq!(provider_from(Ok(br#"{"kind":"local"}"#.to_vec())).unwrap().kind, ProviderKind::Local);
        assert_eq!(provider_from(Err(ErrorKind::NotFound.into())).unwrap(), Provider::default());
    }

    #[test]
    fn status_and_cancellation_never_build_the_engine() {
        let state = LocalState::default();
        let generation = local_status(&state, "truemain-status-test").generation;
        state.ticket("old".into(), generation).unwrap().cancel();
        assert!(state.ticket("old".into(), generation).unwrap().stopped());
        let next = state.ticket("new".into(), generation).unwrap();
        assert!(!next.stopped());
        state.invalidate();
        assert!(next.stopped());
        assert!(state.ticket("late".into(), generation).is_err());
        assert!(state.built().is_none());
    }

    #[test]
    fn the_choice_round_trips_in_the_pages_spelling() {
        let provider = Provider {
            kind: ProviderKind::Local,
        };
        let json = serde_json::to_value(&provider).unwrap();
        assert_eq!(json, serde_json::json!({ "kind": "local" }));
        assert_eq!(serde_json::from_value::<Provider>(json).unwrap(), provider);
        // A file from the URL-based build still reads.
        let older = serde_json::json!({ "kind": "local", "localUrl": "http://127.0.0.1:8765" });
        assert_eq!(serde_json::from_value::<Provider>(older).unwrap(), provider);
    }

    #[test]
    fn a_refused_request_reads_as_a_400_and_a_missing_model_as_a_message() {
        assert!(matches!(
            http_of(LocalError::Invalid("bad".into())),
            crate::jev::JevError::Http(crate::jev::JevHttpError { status: 400, .. })
        ));
        assert_eq!(
            serde_json::to_value(http_of(LocalError::NotInstalled)).unwrap(),
            serde_json::json!("the local Jev model is not downloaded")
        );
    }
}
