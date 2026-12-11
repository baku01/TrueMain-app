//! The personal build's other sources of numbers, chosen in Settings
//! (`utils/data-source.ts`): Blitz's, lolalytics' and Tencent's public read
//! endpoints, and op.gg's official API (its MCP server, published for third parties).
//! The webview cannot read them itself — no CORS header for its origin, and a
//! CSP that only reaches Data Dragon — so the shell does, the way `news.rs`
//! fetches Riot's patch notes. Which addresses is the shell's rule: a known
//! base and a path of plain segments, or one of op.gg's `lol_*` tools; never
//! a URL the webview makes up.
//!
//! Answers are kept for twenty minutes (`TTL`): they move with a patch, and a
//! page flicked back and forth must not ask twice for the same thing; the same
//! read asked by two windows at once goes out once. They are kept as the text
//! that came, at most `CACHE_BYTES` of it, and handed to the webview as that
//! text (`RawValue`) — never held or re-encoded as a tree of values.

use std::collections::HashMap;
use std::future::Future;
use std::sync::{Arc, LazyLock, Mutex};
use std::time::{Duration, Instant};

use serde_json::value::RawValue;
use tokio::sync::OnceCell;

use crate::sync::MutexExt;

/// How long an answer is kept. Short enough that a source publishing a new
/// patch (Blitz and op.gg switch over during the day) shows within the
/// session, long enough that moving between pages does not ask again.
const TTL: Duration = Duration::from_secs(20 * 60);
const TIMEOUT: Duration = Duration::from_secs(30);
/// A source that does not even accept the connection in this long is down;
/// the page says so rather than waiting out `TIMEOUT`.
const CONNECT_TIMEOUT: Duration = Duration::from_secs(10);
const OPGG_MCP: &str = "https://mcp-api.op.gg/mcp";

/// What the cache holds at most; the oldest answers go first past it.
const CACHE_BYTES: usize = 32 * 1024 * 1024;

/// An answer, as the JSON text that came: op.gg's text answers are kept as
/// a JSON string.
type Answer = Result<Arc<RawValue>, String>;
/// When each answer came, by the read it answers.
type Cache = HashMap<String, (Instant, Arc<RawValue>)>;
/// The reads on their way, each shared by everyone who asks it meanwhile.
type InFlight = HashMap<String, Arc<OnceCell<Answer>>>;

static CACHE: LazyLock<Mutex<Cache>> = LazyLock::new(|| Mutex::new(HashMap::new()));
static IN_FLIGHT: LazyLock<Mutex<InFlight>> = LazyLock::new(|| Mutex::new(HashMap::new()));

/// One client for every read: its connections and TLS sessions are reused.
static CLIENT: LazyLock<Result<reqwest::Client, String>> = LazyLock::new(|| {
    reqwest::Client::builder()
        .timeout(TIMEOUT)
        .connect_timeout(CONNECT_TIMEOUT)
        .user_agent(concat!("TrueMain-Desktop/", env!("CARGO_PKG_VERSION")))
        .build()
        .map_err(|error| error.to_string())
});

/// The base a `source` names. lolalytics answers every view on one address
/// (`?ep=`), so its path is empty.
fn base(source: &str) -> Option<&'static str> {
    match source {
        "data" => Some("https://data.v2.iesdev.com/api/v1/query_objects/prod/lol/"),
        // The account reads sit at the root (`riot_account/…`), the match reads under `lol/`: each path carries its own prefix.
        "lol" => Some("https://lol.v2.iesdev.com/"),
        "utils" => Some("https://utils.iesdev.com/static/json/lol/"),
        // Blitz's champion insights (tips, strengths, weaknesses), published beside its site.
        "nexus" => Some("https://utils.iesdev.com/static/json/nexus/lol/"),
        "lolalytics" => Some("https://a1.lolalytics.com/mega/"),
        // lolalytics' own pages' data, for what its API does not answer (a
        // champion against one opponent): `{champion}/vs/{opponent}/build/q-data.json`.
        "lolalyticsweb" => Some("https://lolalytics.com/lol/"),
        // The guides lol.qq.com's own pages load: scripts (`var X = {…};`), read as their object.
        "tencent" => Some("https://lol.qq.com/act/lbp/common/guides/"),
        // Any player's mastery points per champion, which Blitz does not keep:
        // the page itself, handed over as text for the app to read.
        "championmastery" => Some("https://championmastery.gg/"),
        // op.gg's own champion pages, for what its API does not carry (a
        // jungler's paths): the page itself, handed over as text.
        "opggweb" => Some("https://op.gg/"),
        // Mobalytics' GraphQL endpoint, the one its own pages ask: `query` with
        // the query in the address (`?query={…}`), answered as JSON.
        "mobalytics" => Some("https://app.mobalytics.gg/api/lol/graphql/v1/"),
        _ => None,
    }
}

/// Plain segments only: no scheme, no `..`, nothing that leaves the base. A
/// player's Riot ID comes percent-encoded (`twtv%20Peng04`, Korean names), so
/// `%` is allowed — but never an encoded slash or dot, which could climb out.
fn safe_path(path: &str) -> bool {
    let lower = path.to_ascii_lowercase();
    !path.is_empty()
        && !lower.contains("%2f")
        && !lower.contains("%2e")
        && !lower.contains("%5c")
        && path.split('/').all(|segment| {
            !segment.is_empty()
                && segment != ".."
                && segment
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b"-_.%".contains(&b))
        })
}

fn url(source: &str, path: &str) -> Result<String, String> {
    let base = base(source).ok_or_else(|| format!("{source} is not a known source"))?;
    let ok = if source == "lolalytics" {
        path.is_empty()
    } else {
        safe_path(path)
    };
    if !ok {
        return Err(format!("{path} is not a {source} path"));
    }
    Ok(format!("{base}{path}"))
}

/// Forget every kept answer: the next read asks the source again. Called when
/// the player changes the source or the patch it is read at, so the window
/// that reloads shows what they picked, never a cached older patch.
#[tauri::command]
pub fn clear_source_cache() -> Result<(), String> {
    CACHE.lock_or_recover().clear();
    Ok(())
}

fn cached(key: &str) -> Option<Arc<RawValue>> {
    CACHE
        .lock_or_recover()
        .get(key)
        .filter(|(at, _)| at.elapsed() < TTL)
        .map(|(_, raw)| Arc::clone(raw))
}

/// Keep `raw` under `key`, dropping what expired, then the oldest answers
/// while the whole is past `CACHE_BYTES`.
fn keep(key: String, raw: Arc<RawValue>) {
    let mut cache = CACHE.lock_or_recover();
    cache.retain(|_, (at, _)| at.elapsed() < TTL);
    cache.insert(key, (Instant::now(), raw));
    let mut total: usize = cache.values().map(|(_, raw)| raw.get().len()).sum();
    while total > CACHE_BYTES {
        let Some(oldest) = cache
            .iter()
            .min_by_key(|(_, (at, _))| *at)
            .map(|(key, _)| key.clone())
        else {
            break;
        };
        if let Some((_, raw)) = cache.remove(&oldest) {
            total -= raw.get().len();
        }
    }
}

/// The kept answer to `key`, else `fetch`'s — one `fetch` for everyone who
/// asks `key` while it is on its way. A failure is not kept: the next ask
/// tries again.
async fn read_once<F, Fut>(key: String, fetch: F) -> Answer
where
    F: FnOnce() -> Fut,
    Fut: Future<Output = Answer>,
{
    if let Some(raw) = cached(&key) {
        return Ok(raw);
    }
    let cell = Arc::clone(IN_FLIGHT.lock_or_recover().entry(key.clone()).or_default());
    let answer = cell
        .get_or_init(|| async {
            let answer = fetch().await;
            if let Ok(raw) = &answer {
                keep(key.clone(), Arc::clone(raw));
            }
            answer
        })
        .await
        .clone();
    let mut in_flight = IN_FLIGHT.lock_or_recover();
    if in_flight
        .get(&key)
        .is_some_and(|kept| Arc::ptr_eq(kept, &cell))
    {
        in_flight.remove(&key);
    }
    answer
}

fn client() -> Result<reqwest::Client, String> {
    CLIENT.clone()
}

/// One read of a source: `source` picks the base, `path` the endpoint under it.
#[tauri::command]
pub async fn source_get(
    source: String,
    path: String,
    query: Vec<(String, String)>,
) -> Result<Box<RawValue>, String> {
    let url = url(&source, &path)?;
    let key = format!("{url} {query:?}");
    let raw = read_once(key, || async move {
        let text = client()?
            .get(url)
            .query(&query)
            .send()
            .await
            .and_then(|response| response.error_for_status())
            .map_err(|error| format!("{source} answered {error}"))?
            .text()
            .await
            .map_err(|error| error.to_string())?;
        let value = if source == "tencent" {
            script_object(&text)
        } else if source == "championmastery" || source == "opggweb" {
            serde_json::value::to_raw_value(&text).map_err(|error| error.to_string())
        } else {
            RawValue::from_string(text).map_err(|error| error.to_string())
        }?;
        Ok(Arc::from(value))
    })
    .await?;
    // A copy of text already checked: no second parse on a kept answer.
    Ok(raw.as_ref().to_owned())
}

/// One page of a source read as text and reduced by `reduce`, kept — for the
/// cache's twenty minutes, like any read — as what it makes, never as the
/// page (`championmastery.rs`).
pub(crate) async fn read_page<R>(
    source: &str,
    path: &str,
    query: Vec<(String, String)>,
    reduce: R,
) -> Answer
where
    R: FnOnce(String) -> Answer,
{
    let url = url(source, path)?;
    let key = format!("{url} {query:?} reduced");
    read_once(key, || async move {
        let text = client()?
            .get(url)
            .query(&query)
            .send()
            .await
            .and_then(|response| response.error_for_status())
            .map_err(|error| format!("{source} answered {error}"))?
            .text()
            .await
            .map_err(|error| error.to_string())?;
        reduce(text)
    })
    .await
}

/// One read of Blitz's `lol` base as the bytes that came, past the cache: for
/// the answers the shell reduces itself and keeps as what they make
/// (`blitz_history.rs`), which would only churn `CACHE_BYTES` here.
pub(crate) async fn fetch_bytes_lol(path: String) -> Result<Vec<u8>, String> {
    let url = url("lol", &path)?;
    let bytes = client()?
        .get(url)
        .send()
        .await
        .and_then(|response| response.error_for_status())
        .map_err(|error| format!("lol answered {error}"))?
        .bytes()
        .await
        .map_err(|error| error.to_string())?;
    Ok(bytes.to_vec())
}

/// The object a script assigns (`var CHAMPION_DETAIL_103={…};/* … */`):
/// the first JSON value from its first brace, whatever follows it.
fn script_object(text: &str) -> Result<Box<RawValue>, String> {
    let start = text.find('{').ok_or("no object in the script")?;
    serde_json::Deserializer::from_str(&text[start..])
        .into_iter::<Box<RawValue>>()
        .next()
        .ok_or("no object in the script")?
        .map_err(|error| error.to_string())
}

/// One of op.gg's League tools — `lol_` and lower-case words, nothing else.
fn opgg_tool(tool: &str) -> bool {
    tool.strip_prefix("lol_").is_some_and(|rest| {
        !rest.is_empty() && rest.bytes().all(|b| b.is_ascii_lowercase() || b == b'_')
    })
}

/// The tool's answer out of a JSON-RPC reply, sent as plain JSON or as a
/// server-sent event (`data: {...}`), whichever the server picked.
fn opgg_text(body: &str) -> Result<String, String> {
    let json = body
        .lines()
        .find_map(|line| line.strip_prefix("data:").map(str::trim))
        .unwrap_or(body.trim());
    let reply: serde_json::Value = serde_json::from_str(json).map_err(|e| e.to_string())?;
    if let Some(error) = reply.get("error") {
        return Err(format!("op.gg answered {error}"));
    }
    let result = &reply["result"];
    let text = result["content"][0]["text"]
        .as_str()
        .unwrap_or_default()
        .to_string();
    if result["isError"].as_bool() == Some(true) {
        return Err(format!("op.gg answered {text}"));
    }
    Ok(text)
}

/// One call to op.gg's official API: the tool's text answer, as op.gg writes it.
#[tauri::command]
pub async fn opgg_call(tool: String, arguments: serde_json::Value) -> Result<String, String> {
    if !opgg_tool(&tool) {
        return Err(format!("{tool} is not an op.gg League tool"));
    }
    let key = format!("opgg {tool} {arguments}");
    let raw = read_once(key, || async move {
        let request = serde_json::json!({
            "jsonrpc": "2.0",
            "id": 1,
            "method": "tools/call",
            "params": { "name": tool, "arguments": arguments },
        });
        let body = client()?
            .post(OPGG_MCP)
            .header("Accept", "application/json, text/event-stream")
            .json(&request)
            .send()
            .await
            .and_then(|response| response.error_for_status())
            .map_err(|error| format!("op.gg answered {error}"))?
            .text()
            .await
            .map_err(|error| error.to_string())?;
        let text = opgg_text(&body)?;
        serde_json::value::to_raw_value(&text)
            .map(Arc::from)
            .map_err(|error| error.to_string())
    })
    .await?;
    serde_json::from_str(raw.get()).map_err(|error| error.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_cache_lets_the_oldest_answers_go_past_its_size() {
        let big: Arc<RawValue> =
            Arc::from(serde_json::value::to_raw_value(&"x".repeat(CACHE_BYTES / 2 + 1)).unwrap());
        keep("evict-test first".into(), Arc::clone(&big));
        keep("evict-test second".into(), Arc::clone(&big));
        assert!(cached("evict-test first").is_none());
        assert!(cached("evict-test second").is_some());
    }

    #[tokio::test]
    async fn the_same_read_at_once_goes_out_once_and_is_kept() {
        use std::sync::atomic::{AtomicU32, Ordering};
        let sent = AtomicU32::new(0);
        let fetch = || async {
            sent.fetch_add(1, Ordering::SeqCst);
            tokio::time::sleep(Duration::from_millis(20)).await;
            serde_json::value::to_raw_value(&1)
                .map(Arc::from)
                .map_err(|e| e.to_string())
        };
        let (a, b) = tokio::join!(
            read_once("once-test".into(), fetch),
            read_once("once-test".into(), fetch)
        );
        assert_eq!(a.unwrap().get(), "1");
        assert_eq!(b.unwrap().get(), "1");
        assert_eq!(sent.load(Ordering::SeqCst), 1);
        // Answered from the cache afterwards; nothing left on its way.
        assert!(read_once("once-test".into(), fetch).await.is_ok());
        assert_eq!(sent.load(Ordering::SeqCst), 1);
        assert!(!IN_FLIGHT.lock_or_recover().contains_key("once-test"));
    }

    #[tokio::test]
    async fn a_failed_read_is_asked_again() {
        let failed = read_once("fail-test".into(), || async { Err("offline".to_string()) }).await;
        assert!(failed.is_err());
        let answered = read_once("fail-test".into(), || async {
            serde_json::value::to_raw_value(&2)
                .map(Arc::from)
                .map_err(|e| e.to_string())
        })
        .await;
        assert_eq!(answered.unwrap().get(), "2");
    }

    #[test]
    fn reads_the_object_a_script_assigns() {
        let value = script_object("var X={\"a\":[1]};/* |xGv00|f00 */").unwrap();
        assert_eq!(value.get(), "{\"a\":[1]}");
        assert!(script_object("nothing").is_err());
    }

    #[test]
    fn known_sources_and_plain_paths_only() {
        assert!(url("data", "champion_builds_tags").is_ok());
        assert!(url("utils", "esports/worlds-2026/matches").is_ok());
        assert!(url("lolalytics", "").is_ok());
        assert!(url("lolalytics", "x").is_err());
        assert!(url("lolalyticsweb", "ashe/vs/jinx/build/q-data.json").is_ok());
        assert!(url("lolalyticsweb", "").is_err());
        assert!(url("lolalyticsweb", "ashe/../x").is_err());
        assert!(url("tencent", "champDetail/champDetail_103.js").is_ok());
        assert!(url("mobalytics", "query").is_ok());
        assert!(url("mobalytics", "../query").is_err());
        assert!(url("other", "x").is_err());
        assert!(url("data", "../secret").is_err());
        assert!(url("data", "a//b").is_err());
        assert!(url("lol", "https:").is_err());
        assert!(url("lol", "riot_account/lol/EUW1/twtv%20Peng04/NMIXX").is_ok());
        assert!(url("lol", "riot_account/lol/EUW1/a%2F..%2Fx/y").is_err());
        assert!(url("lol", "lol/match/%2e%2e").is_err());
    }

    #[test]
    fn op_gg_league_tools_only() {
        assert!(opgg_tool("lol_get_champion_analysis"));
        assert!(!opgg_tool("tft_list_meta_decks"));
        assert!(!opgg_tool("lol_"));
        assert!(!opgg_tool("lol_x/../y"));
    }

    #[test]
    fn reads_the_text_from_json_or_an_event() {
        let reply =
            r#"{"jsonrpc":"2.0","id":1,"result":{"content":[{"type":"text","text":"A(1)"}]}}"#;
        assert_eq!(opgg_text(reply).unwrap(), "A(1)");
        assert_eq!(
            opgg_text(&format!("event: message\ndata: {reply}\n")).unwrap(),
            "A(1)"
        );
        let failed = r#"{"result":{"isError":true,"content":[{"text":"bad"}]}}"#;
        assert!(opgg_text(failed).is_err());
    }
}

#[cfg(test)]
mod network {
    use super::*;

    /// The real op.gg call the app makes, through the shell: it must answer, and promptly.
    /// Run by hand: `cargo test --lib sources::network -- --ignored`.
    #[tokio::test]
    #[ignore]
    async fn op_gg_answers_promptly() {
        let started = std::time::Instant::now();
        let text = opgg_call(
            "lol_get_champion_analysis".into(),
            serde_json::json!({ "game_mode": "ranked", "champion": "EZREAL", "position": "adc" }),
        )
        .await
        .expect("op.gg answered");
        assert!(text.contains("LolGetChampionAnalysis"));
        assert!(
            started.elapsed() < Duration::from_secs(15),
            "took {:?}",
            started.elapsed()
        );
    }
}
