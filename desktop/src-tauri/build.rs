/// Every command the shell registers (`generate_handler!` in `src/lib.rs`).
///
/// Listed here so Tauri generates an `allow-<command>` permission for each and,
/// with an app manifest present, checks the app's own commands against the
/// capabilities too — not only the plugins'. Without it every window could call
/// every command: an overlay panel could save the Jev key, lock a champion or
/// reset the phone link. Each window is granted what it calls, in
/// `capabilities/`. A command missing here has no permission to grant and is
/// refused everywhere; `lib.rs`'s tests keep this list and the handler's equal.
const COMMANDS: &[&str] = &[
    "set_window_theme",
    "set_app_icon",
    "focus_window",
    "set_data_source",
    "current_state",
    "current_game",
    "source_get",
    "blitz_history_games",
    "championmastery_points",
    "jev_key_status",
    "jev_set_key",
    "jev_system_one",
    "jev_set_provider",
    "jev_local_status",
    "jev_local_download",
    "jev_local_remove",
    "jev_local_cancel",
    "jev_teacher_rank",
    "opgg_call",
    "clear_source_cache",
    "open_on_site",
    "player_record",
    "player_history",
    "player_game",
    "overlay_view",
    "set_overlay_settings",
    "overlay_check_trigger",
    "overlay_read_binds",
    "overlay_preview",
    "overlay_fit",
    "loading_players",
    "import_runes",
    "import_kit_item_set",
    "write_recommended_item_sets",
    "kits_get",
    "kits_set",
    "champ_select_hover",
    "champ_select_lock",
    "champ_select_choices",
    "champ_select_spells",
    "lobby_choices",
    "lobby_slot_set",
    "set_menu_language",
    "graphics_settings",
    "set_graphics_settings",
    "ready_check_settings",
    "set_ready_check_settings",
    "autostart_enabled",
    "set_autostart",
    "riot_patch_notes_page",
    "open_patch_note",
    "mobafire_page",
    "open_guide_video",
    "phone_link_status",
    "phone_link_set_enabled",
    "phone_link_invite",
    "phone_link_forget",
    "phone_link_reset",
    "phone_link_set_theme",
];

fn main() {
    tauri_build::try_build(
        tauri_build::Attributes::new()
            .app_manifest(tauri_build::AppManifest::new().commands(COMMANDS)),
    )
    .expect("failed to run the Tauri build script");
}
