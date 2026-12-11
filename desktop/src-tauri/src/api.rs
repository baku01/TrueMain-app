//! TrueMain's API, which the app no longer asks.
//!
//! Every number the app shows comes from the other sources
//! (`utils/data-source.ts`, `sources.rs`): the shell holds no client for
//! TrueMain's API at all, so nothing — no read, no draft, no build — can reach
//! it. What is left here is the data-source choice an older version kept,
//! still heard from the webview (`syncDataSourceWithShell`) so that file is
//! overwritten rather than left saying TrueMain.

const DATA_SOURCE_FILE: &str = "data-source.json";

fn data_source_path(identifier: &str) -> std::path::PathBuf {
    dirs::config_dir()
        .unwrap_or_else(|| std::env::temp_dir().join("truemain"))
        .join(identifier)
        .join(DATA_SOURCE_FILE)
}

/// At launch: TrueMain is never the source any more, whatever an older
/// version saved (`data-source.json` held the player's pick).
pub fn load_data_source(identifier: &str) {
    let saved = std::fs::read_to_string(data_source_path(identifier)).ok();
    tracing::info!(
        saved_pick = saved.is_some(),
        "data source: the other sources only"
    );
}

/// The webview's choice of data source, kept for the next launch.
#[tauri::command]
pub fn set_data_source(app: tauri::AppHandle, external: bool) -> Result<(), String> {
    let path = data_source_path(&app.config().identifier);
    if let Some(folder) = path.parent() {
        std::fs::create_dir_all(folder).map_err(|error| error.to_string())?;
    }
    std::fs::write(
        &path,
        serde_json::json!({ "external": external }).to_string(),
    )
    .map_err(|error| error.to_string())
}
