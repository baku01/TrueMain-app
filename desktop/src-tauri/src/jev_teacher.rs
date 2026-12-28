//! Serialized, user-initiated draft simulations. No game data leaves the device.
use jev_local::teacher::{self, Teacher};
use jev_local::Ticket;
use std::path::PathBuf;
use std::sync::{Arc, Weak};
use std::time::Duration;
use tauri::Manager;
use tokio::sync::{watch, Mutex, Notify, OnceCell};

use crate::jev_local::{LocalState, ProviderKind};
use crate::sync::MutexExt;

type Model = Arc<Mutex<Teacher>>;
const CANCELLED: &str = "Teacher: cancelled";

/// A cold read is shared, including a failed download. Only ranking a
/// purchase takes the model lock. Retiring the session wakes its downloader.
struct Session {
    model: OnceCell<Result<Model, String>>,
    retired: watch::Sender<bool>,
    waiters: std::sync::Mutex<Vec<Weak<Ticket>>>,
}

impl Default for Session {
    fn default() -> Self {
        Self {
            model: OnceCell::new(),
            retired: watch::channel(false).0,
            waiters: std::sync::Mutex::default(),
        }
    }
}

impl Session {
    fn join(&self, ticket: &Arc<Ticket>) {
        let mut waiters = self.waiters.lock_or_recover();
        waiters.retain(|waiter| waiter.strong_count() > 0);
        waiters.push(Arc::downgrade(ticket));
    }

    // A follower can outlive the request that started the transfer.
    fn needed(&self) -> Result<Duration, String> {
        if *self.retired.borrow() {
            return Err(CANCELLED.into());
        }
        self.waiters
            .lock_or_recover()
            .iter()
            .filter_map(Weak::upgrade)
            .filter(|ticket| !ticket.stopped())
            .map(|ticket| ticket.remaining())
            .max()
            .ok_or_else(|| CANCELLED.to_string())
    }

    async fn transfer(
        &self,
        wake: &Notify,
        request: impl std::future::Future<Output = Result<Vec<u8>, String>>,
    ) -> Result<Vec<u8>, String> {
        let mut retired = self.retired.subscribe();
        tokio::pin!(request);
        loop {
            let remaining = self.needed()?;
            tokio::select! {
                biased;
                _ = retired.changed() => return Err(CANCELLED.into()),
                _ = wake.notified() => continue,
                _ = tokio::time::sleep(remaining) => continue,
                result = &mut request => return result,
            }
        }
    }
}

#[derive(Default, Clone)]
pub struct State(Arc<std::sync::Mutex<Arc<Session>>>, Arc<Notify>);

impl State {
    pub fn wake_download(&self) {
        self.1.notify_one();
    }

    fn retire(&self) {
        let old = std::mem::take(&mut *self.0.lock_or_recover());
        old.retired.send_replace(true);
    }

    // Commit under the same lock as retirement: no old download can
    // reinstall a model after removal. Never hold this lock over the network.
    fn commit(
        &self,
        session: &Arc<Session>,
        file: &std::path::Path,
        bytes: &[u8],
    ) -> Result<(), String> {
        let current = self.0.lock_or_recover();
        if !Arc::ptr_eq(&current, session) {
            return Err(CANCELLED.into());
        }
        session.needed()?;
        crate::private_file::write(file, bytes).map_err(|e| e.to_string())
    }
}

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
    app.state::<State>().retire();
}

pub async fn remove(app: &tauri::AppHandle) -> Result<(), String> {
    let file = path(&app.config().identifier)?;
    let state = app.state::<State>().inner().clone();
    tokio::task::spawn_blocking(move || {
        let mut current = state.0.lock_or_recover();
        let old = std::mem::take(&mut *current);
        old.retired.send_replace(true);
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

async fn load(state: State, session: Arc<Session>, identifier: String) -> Result<Model, String> {
    session.needed()?;
    let file = path(&identifier)?;
    let cached = file.clone();
    let current = session.clone();
    let loaded = tokio::task::spawn_blocking(move || -> Result<Option<Teacher>, String> {
        if !installed(&identifier) {
            return Ok(None);
        }
        current.needed()?;
        let Ok(bytes) = std::fs::read(cached) else {
            return Ok(None);
        };
        // A cancelled read is not a cache miss for the next caller.
        match Teacher::load_while(&bytes, || current.needed().map(|_| ())) {
            Err(error) if error == CANCELLED => Err(error),
            result => Ok(result.ok()),
        }
    })
    .await
    .map_err(|e| e.to_string())??;
    if let Some(model) = loaded {
        session.needed()?;
        return Ok(Arc::new(Mutex::new(model)));
    }
    let bytes = session.transfer(&state.1, download()).await?;
    tokio::task::spawn_blocking(move || {
        let loaded = Teacher::load_while(&bytes, || session.needed().map(|_| ()))?;
        state.commit(&session, &file, &bytes)?;
        Ok(Arc::new(Mutex::new(loaded)))
    })
    .await
    .map_err(|e| e.to_string())?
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
    generation: u64,
    request_id: String,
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
    let state = app.state::<State>().inner().clone();
    let ticket = Arc::new(app.state::<LocalState>().ticket(request_id, generation)?);
    ticket.check().map_err(|e| e.to_string())?;
    let identifier = app.config().identifier.clone();
    let config = identifier.clone();
    let source = state.clone();
    let (provider, session) = tokio::task::spawn_blocking(move || {
        let session = source.0.lock_or_recover().clone();
        (crate::jev_local::read_provider(&config), session)
    })
    .await
    .map_err(|e| e.to_string())?;
    if provider?.kind != ProviderKind::Local {
        return Err("Teacher: local provider is disabled".into());
    }
    ticket.check().map_err(|e| e.to_string())?;
    if session.model.get().is_none() {
        session.join(&ticket);
    }
    let result = session.model.get_or_try_init(|| async {
        let loaded = load(state.clone(), session.clone(), identifier).await;
        // An abandoned attempt must leave the cell open for a newer arrival.
        if matches!(&loaded, Err(error) if error == CANCELLED) {
            return Err(CANCELLED.to_string());
        }
        session.needed()?;
        Ok(loaded)
    }).await?;
    let model = match result {
        Ok(model) => model.clone(),
        Err(error) => {
            // Existing waiters see the same failure. A new click can try again.
            let mut current = state.0.lock_or_recover();
            if Arc::ptr_eq(&current, &session) {
                *current = Arc::default();
            }
            return Err(error.clone());
        }
    };
    ticket.check().map_err(|e| e.to_string())?;
    let mut model = model.lock_owned().await;
    tokio::task::spawn_blocking(move || {
        ticket.check().map_err(|e| e.to_string())?;
        if *session.retired.borrow() {
            return Err(CANCELLED.into());
        }
        model.rank(&champions, &roles, &items, &runes, slot, &candidates, &ticket)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    fn join(session: &Session) -> Arc<Ticket> {
        let ticket = Arc::new(Ticket::new(Duration::from_secs(120)));
        session.join(&ticket);
        ticket
    }

    #[tokio::test]
    async fn losing_the_last_waiter_stops_a_pending_transfer_and_fences_the_write() {
        let state = State::default();
        let session = state.0.lock_or_recover().clone();
        let ticket = join(&session);
        let (start, started) = tokio::sync::oneshot::channel();
        let request = async {
            start.send(()).unwrap();
            std::future::pending().await
        };
        let cancel = async {
            started.await.unwrap();
            ticket.cancel();
            state.wake_download();
        };
        let (result, ()) = tokio::time::timeout(Duration::from_secs(2), async {
            tokio::join!(session.transfer(&state.1, request), cancel)
        })
        .await
        .unwrap();
        assert_eq!(result.unwrap_err(), CANCELLED);
        let file = std::env::temp_dir().join(format!("teacher-{}", uuid::Uuid::new_v4()));
        assert_eq!(state.commit(&session, &file, b"late").unwrap_err(), CANCELLED);
        assert!(!file.exists());
    }

    #[tokio::test]
    async fn cancelling_the_initiator_keeps_the_transfer_alive_for_a_follower() {
        let state = State::default();
        let session = state.0.lock_or_recover().clone();
        let first = join(&session);
        let second = join(&session);
        let bytes = session.transfer(&state.1, async {
            first.cancel();
            state.wake_download();
            tokio::task::yield_now().await;
            Ok(vec![1])
        }).await.unwrap();
        assert_eq!(bytes, vec![1]);
        assert!(session.needed().is_ok());
        second.cancel();
        assert_eq!(session.needed().unwrap_err(), CANCELLED);
    }

    #[tokio::test]
    async fn cold_waiters_share_one_attempt_and_retirement_fences_the_write() {
        let state = State::default();
        let session = state.0.lock_or_recover().clone();
        let _waiter = join(&session);
        let attempts = std::sync::atomic::AtomicUsize::new(0);
        let attempt = || async {
            attempts.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
            tokio::task::yield_now().await;
            Err("offline".to_string())
        };
        let (first, second) = tokio::join!(
            session.model.get_or_init(attempt),
            session.model.get_or_init(attempt),
        );
        assert_eq!(attempts.load(std::sync::atomic::Ordering::Relaxed), 1);
        assert!(std::ptr::eq(first, second));
        let mut retired = session.retired.subscribe();
        state.retire();
        assert!(retired.has_changed().unwrap());
        assert!(*retired.borrow_and_update());
        let file = std::env::temp_dir().join(format!("teacher-{}", uuid::Uuid::new_v4()));
        assert!(state.commit(&session, &file, b"stale").is_err());
        assert!(!file.exists());
    }
}
