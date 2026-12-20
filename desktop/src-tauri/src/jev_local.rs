//! Who answers the Jev questions: TypeSafe's API (paid, with the player's key)
//! or OpenJev Verdict run in this process (`crates/jev-local`, free, offline
//! once downloaded). The choice lives in the app's config folder beside the
//! key; the model, ~610 MB, in its data folder, downloaded only on the
//! player's click in Settings.

use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, OnceLock};
use std::time::Duration;

use jev_local::{LocalError, LocalJev};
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

/// The saved choice; TypeSafe when none is saved or the file does not read back.
pub fn read_provider(identifier: &str) -> Provider {
    provider_path(identifier)
        .and_then(|path| std::fs::read(path).ok())
        .and_then(|bytes| serde_json::from_slice::<Provider>(&bytes).ok())
        .unwrap_or_default()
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
}

impl LocalState {
    pub fn engine(&self, identifier: &str) -> Result<Arc<LocalJev>, String> {
        self.engine
            .get_or_init(|| {
                let root = dirs::data_local_dir()
                    .ok_or("no data folder to keep the local Jev model in")?
                    .join(identifier)
                    .join("jev-local");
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
    pub installed: bool,
    pub teacher_installed: bool,
    pub downloading: bool,
    pub total_bytes: u64,
    /// What a download cut short left on disk, for Settings to offer deleting.
    pub leftover_bytes: u64,
    pub model: &'static str,
}

pub fn local_status(state: &LocalState, identifier: &str) -> LocalStatus {
    let engine = state.engine(identifier).ok();
    let downloading = state.downloading();
    LocalStatus {
        installed: engine.as_ref().is_some_and(|engine| engine.installed()),
        teacher_installed: crate::jev_teacher::installed(identifier),
        downloading,
        total_bytes: jev_local::total_bytes(),
        leftover_bytes: match &engine {
            Some(engine) if !downloading => engine.leftover_bytes(),
            _ => 0,
        },
        model: "OpenJev Verdict 1.4 (heman10x/rlcd-modernbert-151m)",
    }
}

#[derive(Clone, Serialize)]
struct Progress {
    received: u64,
    total: u64,
}

#[tauri::command]
pub fn jev_local_status(app: tauri::AppHandle) -> LocalStatus {
    local_status(&app.state::<LocalState>(), &app.config().identifier)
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

/// Drop every local ask still queued: the page gave up on them (its time
/// limit), so the model does not read on for nobody. The one reading ends.
#[tauri::command]
pub fn jev_local_cancel(app: tauri::AppHandle) {
    if let Some(engine) = app.state::<LocalState>().built() {
        engine.cancel();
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
    crate::jev_teacher::remove(&app).await?;
    let engine = state.engine(&identifier)?;
    tokio::task::spawn_blocking(move || engine.remove())
        .await
        .map_err(|error| error.to_string())?
        .map_err(|error| error.to_string())?;
    Ok(local_status(&state, &identifier))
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
