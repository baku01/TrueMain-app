//! The TrueMain companion app.
//!
//! The Rust side owns the connection to the League client and derives the
//! app's state from it; the frontend renders that state and never talks to the
//! client itself. That split is what keeps the navigation rule — which screen
//! belongs to which phase — in one place.

mod api;
mod autostart;
mod blitz_history;
mod championmastery;
mod champselect;
mod chrome;
mod game;
mod graphics;
mod itemsets;
mod jev;
mod jev_local;
mod jev_teacher;
mod kits;
mod loading;
mod lobby;
mod menu;
mod mobafire;
mod news;
mod overlay;
mod phone_link;
mod private_file;
mod ready_check;
mod record;
mod runes;
#[cfg(windows)]
mod shortcut_icon;
#[cfg(debug_assertions)]
mod sim;
mod site;
mod sources;
mod supervisor;
mod sync;
mod window_state;

use std::sync::{Arc, Mutex};

use tauri::Manager;

use game::SharedGame;
use record::{GameCache, SharedClient};
use shell_state::AppState;
use supervisor::SharedState;

use crate::sync::MutexExt;

/// The state the frontend reads on mount.
///
/// Needed because the frontend can finish mounting *after* the supervisor has
/// already published; without this it would sit on a default state until the
/// player's next action changed something.
#[tauri::command]
fn current_state(shared: tauri::State<'_, SharedState>) -> AppState {
    shared.lock_or_recover().clone()
}

/// Open one of the site's pages in the player's browser — the site this build
/// belongs to (`site.rs`), so a preprod build never sends a player to
/// production. The webview names the path only; the host is the shell's.
#[tauri::command]
fn open_on_site(app: tauri::AppHandle, path: String) -> Result<(), String> {
    use tauri_plugin_shell::ShellExt;

    let url = site::page(&site::base(), &path)
        .ok_or_else(|| format!("{path} is not a page of the site"))?;
    // The shell plugin's opener is deprecated in favour of `tauri-plugin-opener`,
    // which this one call does not justify adding; it has no scope to check
    // from Rust, so the path rule above is the whole guard.
    #[allow(deprecated)]
    app.shell()
        .open(url, None)
        .map_err(|error| error.to_string())
}

pub fn run() {
    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| "truemain_desktop_lib=info,lcu=info".into()),
        )
        .init();

    let shared: SharedState = Arc::new(Mutex::new(AppState::default()));
    let client = SharedClient::default();

    let context = tauri::generate_context!();
    // Before the builder: WebView2's switches must be set before the first webview exists.
    let graphics = graphics::Graphics::load_before_webviews(&context.config().identifier);
    api::load_data_source(&context.config().identifier);

    // First, so a second launch only brings this one's window forward: two
    // supervisors would follow the same client twice.
    let builder =
        tauri::Builder::default().plugin(tauri_plugin_single_instance::init(|app, _, _| {
            menu::show_window(app)
        }));
    #[cfg(target_os = "macos")]
    let builder = builder.plugin(tauri_nspanel::init());

    builder
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            Some(vec![autostart::AUTOSTART_ARG]),
        ))
        .manage(shared.clone())
        .manage(client.clone())
        .manage(champselect::ChampSelectWriter::new(client.clone()))
        .manage(GameCache::default())
        .manage(jev_local::LocalState::default())
        .manage(jev_teacher::State::default())
        .manage(SharedGame::default())
        .manage(loading::SharedLoading::default())
        .manage(graphics)
        .invoke_handler(tauri::generate_handler![
            chrome::set_window_theme,
            chrome::set_app_icon,
            chrome::focus_window,
            api::set_data_source,
            current_state,
            game::current_game,
            sources::source_get,
            blitz_history::blitz_history_games,
            championmastery::championmastery_points,
            jev::jev_key_status,
            jev::jev_set_key,
            jev::jev_system_one,
            jev::jev_set_provider,
            jev_local::jev_local_status,
            jev_local::jev_local_download,
            jev_local::jev_local_remove,
            jev_local::jev_local_cancel,
            jev_teacher::jev_teacher_rank,
            sources::opgg_call,
            sources::clear_source_cache,
            open_on_site,
            record::player_record,
            record::player_history,
            record::player_game,
            overlay::overlay_view,
            overlay::set_overlay_settings,
            overlay::overlay_check_trigger,
            overlay::overlay_read_binds,
            overlay::overlay_preview,
            overlay::overlay_fit,
            loading::loading_players,
            runes::import_runes,
            itemsets::import_kit_item_set,
            itemsets::write_recommended_item_sets,
            kits::kits_get,
            kits::kits_set,
            champselect::champ_select_hover,
            champselect::champ_select_lock,
            champselect::champ_select_choices,
            champselect::champ_select_spells,
            lobby::lobby_choices,
            lobby::lobby_slot_set,
            menu::set_menu_language,
            graphics::graphics_settings,
            graphics::set_graphics_settings,
            ready_check::ready_check_settings,
            ready_check::set_ready_check_settings,
            autostart::autostart_enabled,
            autostart::set_autostart,
            news::riot_patch_notes_page,
            news::open_patch_note,
            mobafire::mobafire_page,
            mobafire::open_guide_video,
            phone_link::phone_link_status,
            phone_link::phone_link_set_enabled,
            phone_link::phone_link_invite,
            phone_link::phone_link_forget,
            phone_link::phone_link_reset,
            phone_link::phone_link_set_theme,
        ])
        // The overlay's panel is a window too: without this, closing the
        // app's window would leave the app running with no window to show.
        .on_window_event(|window, event| {
            if window.label() != "main" {
                return;
            }
            match event {
                // Closing the window hides it, as Blitz's does: the app stays in
                // the tray (the menu bar and the Dock on macOS), following the
                // client for the overlay and champion select. The tray's icon or
                // the Dock (`RunEvent::Reopen`) brings it back; the tray's Quit
                // or ⌘Q quits.
                //
                // The hidden webview still does the work champion select asks
                // of it — bring the window forward, import the runes and the
                // item sets. WKWebView suspends a hidden page by default (macOS
                // 14+), which would hold that until the window was opened:
                // `tauri.macos.conf.json` asks it to throttle instead, as
                // Chromium does a hidden window's page on Windows.
                tauri::WindowEvent::CloseRequested { api, .. } => {
                    api.prevent_close();
                    let _ = window.hide();
                    // Out of sight on Windows too: WebView2 is not told by the hide alone (`chrome::set_in_sight`).
                    if let Some(main) = window.app_handle().get_webview_window("main") {
                        chrome::set_in_sight(&main, false);
                    }
                }
                tauri::WindowEvent::Destroyed => window.app_handle().exit(0),
                _ => {}
            }
        })
        .setup(move |app| {
            let handle = app.handle().clone();
            menu::install(app)?;
            app.manage(kits::Kits::new(&handle));
            app.manage(ready_check::ReadyCheck::load(&handle));
            phone_link::setup(&handle);
            overlay::setup(&handle)?;
            // Started at login (`autostart`): placed but not shown, in the tray until opened.
            window_state::restore(&handle, !autostart::launched_at_login());
            tauri::async_runtime::spawn(supervisor::keep_running(handle, shared, client));
            Ok(())
        })
        .build(context)
        .expect("failed to start the TrueMain companion app")
        .run(|app, event| match event {
            tauri::RunEvent::Exit => window_state::save(app),
            #[cfg(target_os = "macos")]
            tauri::RunEvent::Reopen { .. } => menu::show_window(app),
            _ => {}
        });
}

#[cfg(test)]
mod tests {
    use std::collections::BTreeSet;

    /// The commands `generate_handler!` registers, read from this file.
    fn registered() -> BTreeSet<String> {
        let source = include_str!("lib.rs");
        let start = source.find("generate_handler![").expect("the handler") + 18;
        let end = start + source[start..].find(']').expect("its end");
        source[start..end]
            .split(',')
            .map(|path| path.trim().rsplit("::").next().unwrap_or("").to_string())
            .filter(|name| !name.is_empty())
            .collect()
    }

    /// The commands `build.rs` lists for the app manifest.
    fn listed() -> BTreeSet<String> {
        include_str!("../build.rs")
            .lines()
            .filter_map(|line| line.trim().strip_prefix('"')?.strip_suffix("\","))
            .map(str::to_string)
            .collect()
    }

    fn granted(capability: &str) -> BTreeSet<String> {
        let capability: serde_json::Value = serde_json::from_str(capability).unwrap();
        capability["permissions"]
            .as_array()
            .unwrap()
            .iter()
            .filter_map(|permission| permission.as_str()?.strip_prefix("allow-"))
            .map(|command| command.replace('-', "_"))
            .collect()
    }

    #[test]
    fn every_registered_command_has_a_permission() {
        let registered = registered();
        assert_eq!(registered.len(), 59);
        assert_eq!(registered, listed());
    }

    #[test]
    fn the_window_is_granted_every_command_and_the_overlay_only_its_reads() {
        assert_eq!(
            granted(include_str!("../capabilities/default.json")),
            listed()
        );
        let overlay = granted(include_str!("../capabilities/overlay.json"));
        assert!(overlay.is_subset(&listed()));
        for refused in [
            "jev_set_key",
            "jev_system_one",
            "jev_set_provider",
            "jev_local_download",
            "jev_local_remove",
            "jev_teacher_rank",
            "champ_select_lock",
            "lobby_slot_set",
            "write_recommended_item_sets",
            "phone_link_reset",
            "kits_set",
            "set_overlay_settings",
        ] {
            assert!(!overlay.contains(refused), "{refused}");
        }
    }
}
