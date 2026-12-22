//! Serialized, user-initiated draft simulations. No game data leaves the device.
use jev_local::teacher::{self, Teacher};
use std::{path::PathBuf, sync::Arc, time::Duration};
use tauri::Manager;
use tokio::sync::Mutex;

#[derive(Default)]
pub struct State(Arc<Mutex<Option<Teacher>>>);

fn path(identifier: &str) -> Result<PathBuf, String> {
    Ok(dirs::data_local_dir()
        .ok_or("No local data directory")?
        .join(identifier)
        .join("teacher")
        .join("06be2680.pt"))
}

pub fn installed(identifier: &str) -> bool {
    path(identifier)
        .ok()
        .and_then(|p| p.metadata().ok())
        .is_some_and(|m| m.len() == teacher::BYTES as u64)
}

pub fn unload(app: &tauri::AppHandle) {
    let state = Arc::clone(&app.state::<State>().0);
    tauri::async_runtime::spawn_blocking(move || {
        state.blocking_lock().take();
    });
}

pub async fn remove(app: &tauri::AppHandle) -> Result<(), String> {
    let file = path(&app.config().identifier)?;
    let state = Arc::clone(&app.state::<State>().0);
    tokio::task::spawn_blocking(move || {
        let mut model = state.blocking_lock();
        model.take();
        match std::fs::remove_file(file) {
            Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e.to_string()),
            _ => Ok(()),
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

async fn download() -> Result<Vec<u8>, String> {
    let mut response = reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(10))
        .timeout(Duration::from_secs(120))
        .build()
        .map_err(|e| e.to_string())?
        .get(teacher::URL)
        .send()
        .await
        .and_then(reqwest::Response::error_for_status)
        .map_err(|e| e.to_string())?;
    let mut bytes = Vec::with_capacity(teacher::BYTES);
    while let Some(chunk) = response.chunk().await.map_err(|e| e.to_string())? {
        if bytes.len() + chunk.len() > teacher::BYTES {
            return Err("Teacher: unexpected download size".into());
        }
        bytes.extend_from_slice(&chunk);
    }
    Ok(bytes)
}

#[tauri::command]
pub async fn jev_teacher_rank(
    app: tauri::AppHandle,
    champions: Vec<u32>,
    roles: Vec<String>,
    items: Vec<u32>,
    runes: Vec<u32>,
    slot: usize,
    candidates: Vec<u32>,
) -> Result<Vec<u32>, String> {
    if champions.len() != 10
        || roles.len() != 10
        || items.len() > 6
        || runes.len() > 6
        || slot > 6
        || candidates.len() > 512
    {
        return Err("Teacher: invalid draft".into());
    }
    let identifier = app.config().identifier.clone();
    let file = path(&identifier)?;
    // The owned guard follows the blocking task even if the webview goes away.
    let mut model = Arc::clone(&app.state::<State>().0).lock_owned().await;
    let cold = model.is_none();
    let cached = tokio::task::spawn_blocking(move || {
        if crate::jev_local::read_provider(&identifier).kind
            != crate::jev_local::ProviderKind::Local
        {
            return Err("Teacher: local provider is disabled".to_string());
        }
        let bytes = if cold && installed(&identifier) {
            std::fs::read(&file)
                .ok()
                .filter(|data| teacher::verified(data))
        } else {
            None
        };
        Ok((file, bytes))
    })
    .await
    .map_err(|e| e.to_string())??;
    let (file, bytes) = cached;
    let fresh = cold && bytes.is_none();
    let bytes = if fresh {
        Some(download().await?)
    } else {
        bytes
    };
    tokio::task::spawn_blocking(move || {
        if let Some(bytes) = bytes {
            let loaded = Teacher::load(&bytes)?;
            if fresh {
                crate::private_file::write(&file, &bytes).map_err(|e| e.to_string())?;
            }
            *model = Some(loaded);
        }
        model.as_mut().ok_or("Teacher unavailable")?.rank(
            &champions,
            &roles,
            &items,
            &runes,
            slot,
            &candidates,
        )
    })
    .await
    .map_err(|e| e.to_string())?
}
