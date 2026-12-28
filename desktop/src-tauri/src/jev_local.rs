//! Who answers Jev: TypeSafe's API (paid, with the player's key) or the local
//! mode, which asks no text question. There the champion picks are ordered by
//! the source's statistics in the page, and Teacher (`jev_teacher.rs`) orders a
//! build's purchases on this computer. The choice lives in the app's config
//! folder beside the key.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::Duration;

use crate::sync::MutexExt;
use jev_local::{LocalError, Ticket};
use serde::{Deserialize, Serialize};
use tauri::Manager;

const PROVIDER_FILE: &str = "jev-provider.json";
/// Where the local text model that was removed kept its files, in the app's
/// data folder. Teacher's folder is beside it.
const RETIRED_DIR: &str = "jev-local";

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

/// The asks still out, so the page can give one up.
#[derive(Default)]
pub struct LocalState {
    jobs: Mutex<Jobs>,
}

#[derive(Default)]
struct Jobs {
    generation: u64,
    tickets: HashMap<String, Ticket>,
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
}

/// What the local mode holds on disk, for Settings.
#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct LocalStatus {
    pub generation: u64,
    pub teacher_installed: bool,
}

pub fn local_status(state: &LocalState, identifier: &str) -> LocalStatus {
    let generation = state.jobs.lock_or_recover().generation;
    LocalStatus { generation, teacher_installed: crate::jev_teacher::installed(identifier) }
}

/// Delete what the removed text model downloaded, and nothing beside it. A
/// symbolic link in its place is removed itself, never followed.
fn remove_retired(app_data: &Path) -> std::io::Result<()> {
    match std::fs::remove_dir_all(app_data.join(RETIRED_DIR)) {
        Err(error) if error.kind() != std::io::ErrorKind::NotFound => Err(error),
        _ => Ok(()),
    }
}

/// Run at startup, off the main thread: the folder weighed about 610 MB.
pub fn remove_retired_model(identifier: String) {
    let Some(data) = dirs::data_local_dir() else { return };
    std::thread::spawn(move || {
        if let Err(error) = remove_retired(&data.join(identifier)) {
            tracing::warn!("could not delete the retired local model: {error}");
        }
    });
}

/// Retire only the ask the page stopped waiting for.
#[tauri::command]
pub fn jev_local_cancel(app: tauri::AppHandle, request_id: String, generation: u64) {
    if let Ok(ticket) = app.state::<LocalState>().ticket(request_id, generation) {
        ticket.cancel();
        app.state::<crate::jev_teacher::State>().wake_download();
    }
}

/// Delete the downloaded Teacher model.
#[tauri::command]
pub async fn jev_local_remove(app: tauri::AppHandle) -> Result<LocalStatus, String> {
    app.state::<LocalState>().invalidate();
    crate::jev_teacher::remove(&app).await?;
    let identifier = app.config().identifier.clone();
    tokio::task::spawn_blocking(move || local_status(&app.state::<LocalState>(), &identifier))
        .await
        .map_err(|error| error.to_string())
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
    fn a_cancelled_ask_stays_cancelled_and_a_removal_retires_the_others() {
        let state = LocalState::default();
        let generation = local_status(&state, "truemain-status-test").generation;
        state.ticket("old".into(), generation).unwrap().cancel();
        assert!(state.ticket("old".into(), generation).unwrap().stopped());
        let next = state.ticket("new".into(), generation).unwrap();
        assert!(!next.stopped());
        state.invalidate();
        assert!(next.stopped());
        assert!(state.ticket("late".into(), generation).is_err());
    }

    #[test]
    fn only_the_retired_model_is_deleted_and_teacher_stays() {
        let app_data = std::env::temp_dir().join(format!("truemain-retired-{}", uuid::Uuid::new_v4()));
        let retired = app_data.join(RETIRED_DIR).join("models").join("openjev-verdict");
        let teacher = app_data.join("teacher").join("06be2680.pt");
        std::fs::create_dir_all(&retired).unwrap();
        std::fs::write(retired.join("weights"), b"w").unwrap();
        std::fs::create_dir_all(teacher.parent().unwrap()).unwrap();
        std::fs::write(&teacher, b"t").unwrap();
        remove_retired(&app_data).unwrap();
        // A second start finds nothing to delete.
        remove_retired(&app_data).unwrap();
        assert!(!app_data.join(RETIRED_DIR).exists());
        assert_eq!(std::fs::read(&teacher).unwrap(), b"t");
        std::fs::remove_dir_all(&app_data).unwrap();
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
}
