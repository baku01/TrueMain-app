//! Jev (TypeSafe's System One model), asked by the Jev matchup page for its
//! build and rune picks: the request goes out from here, with the player's API
//! key, so the key never reaches the webview once saved. It is kept in the
//! app's config folder, readable by the user alone, and the frontend only ever
//! learns whether one is set and its last four characters. The same questions
//! can go to OpenJev Verdict run in this process instead, free and without a
//! key (`jev_local.rs`).

use std::path::PathBuf;
use std::sync::LazyLock;
use std::time::Duration;

use serde::Serialize;

use tauri::Manager;

use crate::jev_local::{self, Provider, ProviderKind};

const KEY_FILE: &str = "jev-key";
const ENDPOINT: &str = "https://api.typesafe.ai/v1/systemone";
/// A draft's questions answer in well under a second; a stalled call must not hold the page.
const TIMEOUT: Duration = Duration::from_secs(15);

fn client(timeout: Duration) -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .timeout(timeout)
        // An unreachable host fails fast instead of holding the page the full timeout.
        .connect_timeout(Duration::from_secs(5))
        .user_agent(concat!("TrueMain-Desktop/", env!("CARGO_PKG_VERSION")))
        .build()
        .map_err(|error| error.to_string())
}

static CLIENT: LazyLock<Result<reqwest::Client, String>> = LazyLock::new(|| client(TIMEOUT));

/// The key's file, in the app's config folder. No folder, no key: a shared
/// temporary folder is no place for it.
fn key_path(identifier: &str) -> Result<PathBuf, String> {
    dirs::config_dir()
        .map(|dir| dir.join(identifier).join(KEY_FILE))
        .ok_or_else(|| "no config folder to keep the Jev key in".to_string())
}

fn read_key(identifier: &str) -> Option<String> {
    std::fs::read_to_string(key_path(identifier).ok()?)
        .ok()
        .map(|key| key.trim().to_string())
        .filter(|key| !key.is_empty())
}

/// Whether a key is saved, and its last four characters to recognise it by;
/// who answers, and whether a call can go out at all (`ready`: a key for
/// TypeSafe, the model downloaded for the local one).
#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct KeyStatus {
    pub set: bool,
    pub hint: Option<String>,
    pub provider: ProviderKind,
    pub local: jev_local::LocalStatus,
    pub ready: bool,
}

fn status_of(key: Option<&str>, provider: &Provider, local: jev_local::LocalStatus) -> KeyStatus {
    KeyStatus {
        set: key.is_some(),
        hint: key.map(|key| {
            let tail: String = key.chars().rev().take(4).collect();
            tail.chars().rev().collect()
        }),
        provider: provider.kind,
        ready: match provider.kind {
            ProviderKind::Local => local.installed,
            ProviderKind::Typesafe => key.is_some(),
        },
        local,
    }
}

fn current_status(app: &tauri::AppHandle) -> Result<KeyStatus, String> {
    let identifier = &app.config().identifier;
    Ok(status_of(
        read_key(identifier).as_deref(),
        &jev_local::read_provider(identifier)?,
        jev_local::local_status(&app.state::<jev_local::LocalState>(), identifier),
    ))
}

#[tauri::command]
pub async fn jev_key_status(app: tauri::AppHandle) -> Result<KeyStatus, String> {
    tokio::task::spawn_blocking(move || current_status(&app))
        .await
        .map_err(|error| error.to_string())?
}

/// Choose who answers: TypeSafe, or OpenJev Verdict in this process (which
/// answers once downloaded, `jev_local_download`).
#[tauri::command]
pub async fn jev_set_provider(app: tauri::AppHandle, kind: ProviderKind) -> Result<KeyStatus, String> {
    tokio::task::spawn_blocking(move || set_provider(&app, kind))
        .await
        .map_err(|error| error.to_string())?
}

fn set_provider(app: &tauri::AppHandle, kind: ProviderKind) -> Result<KeyStatus, String> {
    jev_local::write_provider(&app.config().identifier, &Provider { kind })?;
    if kind == ProviderKind::Typesafe {
        // ~600 MB the player no longer asks: loaded again if they come back.
        app.state::<jev_local::LocalState>().invalidate();
        crate::jev_teacher::unload(app);
        jev_local::unload_later(&app.state::<jev_local::LocalState>());
    }
    current_status(app)
}

/// Save the key, or forget it with `None` or an empty one.
#[tauri::command]
pub async fn jev_set_key(app: tauri::AppHandle, key: Option<String>) -> Result<KeyStatus, String> {
    tokio::task::spawn_blocking(move || set_key(&app, key))
        .await
        .map_err(|error| error.to_string())?
}

fn set_key(app: &tauri::AppHandle, key: Option<String>) -> Result<KeyStatus, String> {
    let path = key_path(&app.config().identifier)?;
    let key = key
        .map(|key| key.trim().to_string())
        .filter(|key| !key.is_empty());
    match &key {
        None => {
            if path.exists() {
                std::fs::remove_file(&path).map_err(|error| error.to_string())?;
            }
        }
        Some(key) => {
            crate::private_file::write(&path, key.as_bytes()).map_err(|error| error.to_string())?;
        }
    }
    current_status(app)
}

/// The version every call asks for, pinned: `JEV_MODEL` in `app/utils/jev.ts`.
/// The shell writes it over whatever the webview sent, so a page cannot ask
/// (and pay) for another one.
const JEV_MODEL: &str = "jev-1.14.0";
/// A request's questions at most: the page splits its asks into batches of
/// 150 (`batches` in `jev-read.ts`), so more than this is not one of ours.
const MAX_QUESTIONS: usize = 400;
/// A request's size at most, serialized: the texts a draft sends weigh a few
/// tens of KB; anything heavier is refused before it is paid for.
const MAX_BODY_BYTES: usize = 200 * 1024;

/// A call Jev refused, or one refused here before going out: what
/// `failureOf` in `jev-ask.ts` reads — the status, Jev's `retry-after` to
/// wait for, and the message shown.
#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct JevHttpError {
    pub status: u16,
    pub retry_after: Option<String>,
    pub message: String,
}

/// A System One call's failure: an HTTP one carries its status, any other
/// (no key, Jev unreachable) is a message alone, as it was before.
#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(untagged)]
pub enum JevError {
    Http(JevHttpError),
    Other(String),
}

impl From<String> for JevError {
    fn from(message: String) -> Self {
        Self::Other(message)
    }
}

impl From<&str> for JevError {
    fn from(message: &str) -> Self {
        Self::Other(message.to_string())
    }
}

fn too_large(message: String) -> JevError {
    JevError::Http(JevHttpError {
        status: 413,
        retry_after: None,
        message,
    })
}

/// The body that goes out: `model`, `state` and `questions` alone, the model
/// pinned, the questions an object of at most `MAX_QUESTIONS`, the whole at
/// most `MAX_BODY_BYTES`. A refusal reads as Jev's own 400 or 413 would, so
/// the page does not ask the same request again. `model` is `JEV_MODEL` for
/// TypeSafe, `jev_local::LOCAL_MODEL` for a local model.
fn checked_body(body: serde_json::Value, model: &str) -> Result<serde_json::Value, JevError> {
    let refused = |message: String| {
        JevError::Http(JevHttpError {
            status: 400,
            retry_after: None,
            message,
        })
    };
    let serde_json::Value::Object(mut fields) = body else {
        return Err(refused("Jev request refused: not an object".into()));
    };
    if let Some(key) = fields
        .keys()
        .find(|key| !matches!(key.as_str(), "model" | "state" | "questions"))
    {
        return Err(refused(format!("Jev request refused: unexpected `{key}`")));
    }
    let questions = match fields.get("questions") {
        Some(serde_json::Value::Object(questions)) => questions.len(),
        _ => return Err(refused("Jev request refused: no questions".into())),
    };
    if questions > MAX_QUESTIONS {
        return Err(too_large(format!(
            "Jev request refused: {questions} questions, {MAX_QUESTIONS} at most"
        )));
    }
    fields.insert("model".into(), model.into());
    let body = serde_json::Value::Object(fields);
    let size = serde_json::to_vec(&body)
        .map_err(|error| refused(error.to_string()))?
        .len();
    if size > MAX_BODY_BYTES {
        return Err(too_large(format!(
            "Jev request refused: {size} bytes, {MAX_BODY_BYTES} at most"
        )));
    }
    Ok(body)
}

/// One System One call: `body` is the request as TypeSafe documents it
/// (`model`, `state`, `questions`, checked by `checked_body`), the answer
/// handed back as it came.
#[tauri::command]
pub async fn jev_system_one(
    app: tauri::AppHandle,
    body: serde_json::Value,
    request_id: Option<String>,
    generation: Option<u64>,
) -> Result<serde_json::Value, JevError> {
    let local = app.state::<jev_local::LocalState>();
    let ticket = match (request_id, generation) {
        (Some(id), Some(version)) => Some(local.ticket(id, version)?),
        (None, None) => None,
        _ => return Err("incomplete local Jev request".into()),
    };
    // Off the async runtime: a file read blocks its thread.
    let identifier = app.config().identifier.clone();
    let (provider, key) = tokio::task::spawn_blocking(move || {
        (jev_local::read_provider(&identifier), read_key(&identifier))
    })
    .await
    .map_err(|error| error.to_string())?;
    if provider?.kind == ProviderKind::Local {
        let ticket = ticket.ok_or("local Jev ask cancelled")?;
        let body = checked_body(body, jev_local::LOCAL_MODEL)?;
        // Wait asynchronously. Only the one active batch occupies a blocking worker.
        let permit = local.queue.clone().lock_owned().await;
        return tokio::task::spawn_blocking(move || {
            let _permit = permit;
            ticket.check().map_err(jev_local::http_of)?;
            let engine = app.state::<jev_local::LocalState>().engine(&app.config().identifier)?;
            engine.answer(&body, jev_local::LOCAL_MODEL, ticket).map_err(jev_local::http_of)
        })
        .await
        .map_err(|error| error.to_string())?;
    }
    if ticket.is_some() || body["model"] == jev_local::LOCAL_MODEL {
        return Err("local Jev ask cancelled".into());
    }
    let body = checked_body(body, JEV_MODEL)?;
    let response = CLIENT
        .clone()?
        .post(ENDPOINT)
        .bearer_auth(key.ok_or("no Jev API key is set")?)
        .json(&body)
        .send()
        .await
        .map_err(|error| format!("Jev unreachable: {error}"))?;
    let status = response.status();
    let retry_after = response
        .headers()
        .get(reqwest::header::RETRY_AFTER)
        .and_then(|value| value.to_str().ok())
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty());
    let text = response.text().await.map_err(|error| error.to_string())?;
    if !status.is_success() {
        return Err(JevError::Http(JevHttpError {
            status: status.as_u16(),
            retry_after,
            message: format!("Jev answered {status}: {text}"),
        }));
    }
    serde_json::from_str(&text).map_err(|error| JevError::Other(error.to_string()))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn the_status_shows_the_last_four_characters_only() {
        let typesafe = Provider::default();
        let status = status_of(Some("ts-secret-1234"), &typesafe, local(false));
        assert_eq!((status.set, status.hint.as_deref(), status.ready), (true, Some("1234"), true));
        let status = status_of(None, &typesafe, local(true));
        assert_eq!((status.set, status.hint, status.ready), (false, None, false));
    }

    fn local(installed: bool) -> jev_local::LocalStatus {
        jev_local::LocalStatus {
            generation: 0,
            installed,
            teacher_installed: false,
            downloading: false,
            total_bytes: 1,
            leftover_bytes: 0,
            model: "m",
        }
    }

    #[test]
    fn the_local_model_is_ready_once_downloaded_without_a_key() {
        let chosen = Provider {
            kind: ProviderKind::Local,
        };
        assert!(!status_of(Some("key"), &chosen, local(false)).ready);
        let status = status_of(None, &chosen, local(true));
        assert!(status.ready && !status.set);
        assert_eq!(status.provider, ProviderKind::Local);
    }

    fn questions(count: usize) -> serde_json::Value {
        (0..count)
            .map(|index| {
                (
                    format!("q{index}"),
                    json!({ "type": "noul", "question": "?" }),
                )
            })
            .collect::<serde_json::Map<_, _>>()
            .into()
    }

    #[test]
    fn the_model_is_pinned_whatever_the_page_sent() {
        let body =
            checked_body(json!({ "model": "jev-latest", "state": "s", "questions": questions(2) }), JEV_MODEL)
                .unwrap();
        assert_eq!(body["model"], JEV_MODEL);
        let body = checked_body(json!({ "state": { "a": 1 }, "questions": questions(1) }), JEV_MODEL).unwrap();
        assert_eq!(body["model"], JEV_MODEL);
        let body = checked_body(
            json!({ "model": "jev-latest", "state": { "a": 1 }, "questions": questions(1) }),
            jev_local::LOCAL_MODEL,
        )
        .unwrap();
        assert_eq!(body["model"], jev_local::LOCAL_MODEL);
        assert_eq!(body["state"], json!({ "a": 1 }));
    }

    #[test]
    fn only_the_documented_fields_go_out() {
        let error =
            checked_body(json!({ "state": "s", "questions": questions(1), "stream": true }), JEV_MODEL)
                .unwrap_err();
        assert!(matches!(
            error,
            JevError::Http(JevHttpError { status: 400, .. })
        ));
        assert!(matches!(
            checked_body(json!({ "state": "s" }), JEV_MODEL),
            Err(JevError::Http(JevHttpError { status: 400, .. }))
        ));
        assert!(matches!(
            checked_body(json!([1, 2]), JEV_MODEL),
            Err(JevError::Http(JevHttpError { status: 400, .. }))
        ));
        assert!(matches!(
            checked_body(json!({ "state": "s", "questions": ["q"] }), JEV_MODEL),
            Err(JevError::Http(JevHttpError { status: 400, .. }))
        ));
    }

    #[test]
    fn too_many_questions_or_bytes_are_refused_as_too_large() {
        assert!(
            checked_body(json!({ "state": "s", "questions": questions(MAX_QUESTIONS) }), JEV_MODEL).is_ok()
        );
        let error =
            checked_body(json!({ "state": "s", "questions": questions(MAX_QUESTIONS + 1) }), JEV_MODEL)
                .unwrap_err();
        assert!(matches!(
            error,
            JevError::Http(JevHttpError {
                status: 413,
                retry_after: None,
                ..
            })
        ));
        let state = "x".repeat(MAX_BODY_BYTES);
        let error = checked_body(json!({ "state": state, "questions": questions(1) }), JEV_MODEL).unwrap_err();
        assert!(matches!(
            error,
            JevError::Http(JevHttpError { status: 413, .. })
        ));
    }

    #[test]
    fn a_refusal_serializes_as_the_page_reads_it() {
        let error = JevError::Http(JevHttpError {
            status: 429,
            retry_after: Some("2".into()),
            message: "Jev answered 429 Too Many Requests: slow down".into(),
        });
        assert_eq!(
            serde_json::to_value(&error).unwrap(),
            json!({ "status": 429, "retryAfter": "2", "message": "Jev answered 429 Too Many Requests: slow down" })
        );
        assert_eq!(
            serde_json::to_value(JevError::from("no Jev API key is set")).unwrap(),
            json!("no Jev API key is set")
        );
    }
}
