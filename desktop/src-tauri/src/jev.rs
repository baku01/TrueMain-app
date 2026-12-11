//! Jev (TypeSafe's System One model), asked by the Jev matchup page for its
//! build and rune picks: the request goes out from here, with the player's API
//! key, so the key never reaches the webview once saved. It is kept in the
//! app's config folder, readable by the user alone, and the frontend only ever
//! learns whether one is set and its last four characters.

use std::path::PathBuf;
use std::sync::LazyLock;
use std::time::Duration;

use serde::Serialize;

const KEY_FILE: &str = "jev-key";
const ENDPOINT: &str = "https://api.typesafe.ai/v1/systemone";
/// A draft's questions answer in well under a second; a stalled call must not hold the page.
const TIMEOUT: Duration = Duration::from_secs(15);

static CLIENT: LazyLock<Result<reqwest::Client, String>> = LazyLock::new(|| {
    reqwest::Client::builder()
        .timeout(TIMEOUT)
        // An unreachable host fails fast instead of holding the page the full `TIMEOUT`.
        .connect_timeout(Duration::from_secs(5))
        .user_agent(concat!("TrueMain-Desktop/", env!("CARGO_PKG_VERSION")))
        .build()
        .map_err(|error| error.to_string())
});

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

/// Whether a key is saved, and its last four characters to recognise it by.
#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct KeyStatus {
    pub set: bool,
    pub hint: Option<String>,
}

fn status_of(key: Option<&str>) -> KeyStatus {
    KeyStatus {
        set: key.is_some(),
        hint: key.map(|key| {
            let tail: String = key.chars().rev().take(4).collect();
            tail.chars().rev().collect()
        }),
    }
}

#[tauri::command]
pub fn jev_key_status(app: tauri::AppHandle) -> KeyStatus {
    status_of(read_key(&app.config().identifier).as_deref())
}

/// Save the key, or forget it with `None` or an empty one.
#[tauri::command]
pub fn jev_set_key(app: tauri::AppHandle, key: Option<String>) -> Result<KeyStatus, String> {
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
    Ok(status_of(key.as_deref()))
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
/// the page does not ask the same request again.
fn checked_body(body: serde_json::Value) -> Result<serde_json::Value, JevError> {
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
    fields.insert("model".into(), JEV_MODEL.into());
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
) -> Result<serde_json::Value, JevError> {
    let body = checked_body(body)?;
    // Off the async runtime: a file read blocks its thread.
    let identifier = app.config().identifier.clone();
    let key = tokio::task::spawn_blocking(move || read_key(&identifier))
        .await
        .map_err(|error| error.to_string())?
        .ok_or("no Jev API key is set")?;
    let response = CLIENT
        .clone()?
        .post(ENDPOINT)
        .bearer_auth(key)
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
        assert_eq!(
            status_of(Some("ts-secret-1234")),
            KeyStatus {
                set: true,
                hint: Some("1234".into())
            }
        );
        assert_eq!(
            status_of(None),
            KeyStatus {
                set: false,
                hint: None
            }
        );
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
            checked_body(json!({ "model": "jev-latest", "state": "s", "questions": questions(2) }))
                .unwrap();
        assert_eq!(body["model"], JEV_MODEL);
        let body = checked_body(json!({ "state": { "a": 1 }, "questions": questions(1) })).unwrap();
        assert_eq!(body["model"], JEV_MODEL);
        assert_eq!(body["state"], json!({ "a": 1 }));
    }

    #[test]
    fn only_the_documented_fields_go_out() {
        let error =
            checked_body(json!({ "state": "s", "questions": questions(1), "stream": true }))
                .unwrap_err();
        assert!(matches!(
            error,
            JevError::Http(JevHttpError { status: 400, .. })
        ));
        assert!(matches!(
            checked_body(json!({ "state": "s" })),
            Err(JevError::Http(JevHttpError { status: 400, .. }))
        ));
        assert!(matches!(
            checked_body(json!([1, 2])),
            Err(JevError::Http(JevHttpError { status: 400, .. }))
        ));
        assert!(matches!(
            checked_body(json!({ "state": "s", "questions": ["q"] })),
            Err(JevError::Http(JevHttpError { status: 400, .. }))
        ));
    }

    #[test]
    fn too_many_questions_or_bytes_are_refused_as_too_large() {
        assert!(
            checked_body(json!({ "state": "s", "questions": questions(MAX_QUESTIONS) })).is_ok()
        );
        let error =
            checked_body(json!({ "state": "s", "questions": questions(MAX_QUESTIONS + 1) }))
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
        let error = checked_body(json!({ "state": state, "questions": questions(1) })).unwrap_err();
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
