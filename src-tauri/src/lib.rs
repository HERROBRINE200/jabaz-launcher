pub mod commands;
pub mod error;
pub mod modules;
pub mod state;

use state::AppState;
use tracing_subscriber::EnvFilter;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tracing_subscriber::fmt()
        .with_env_filter(
            EnvFilter::from_default_env().add_directive("jabaz_launcher=info".parse().unwrap()),
        )
        .without_time()
        .init();

    let app_state =
        AppState::initialize().expect("Failed to initialize JABAZ Client backend state");

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .manage(app_state)
        .invoke_handler(tauri::generate_handler![
            // System & Dashboard
            commands::get_system_resources,
            commands::get_storage_summary,
            commands::open_folder_in_os,
            // Auth
            commands::list_accounts,
            commands::get_ms_client_id_status,
            commands::set_ms_client_id,
            commands::start_microsoft_login,
            commands::complete_microsoft_login,
            commands::cancel_microsoft_login,
            commands::refresh_account,
            commands::set_active_account,
            commands::logout_account,
            commands::create_offline_account,
            // Versions & Minecraft Engine
            commands::fetch_version_manifest,
            commands::list_loader_versions,
            commands::list_installations,
            commands::install_minecraft_version,
            commands::repair_installation,
            commands::launch_profile,
            commands::list_running_sessions,
            // Java
            commands::detect_java_runtimes,
            commands::check_java_compatibility,
            commands::install_managed_java,
            // Profiles
            commands::list_profiles,
            commands::create_profile,
            commands::update_profile,
            commands::clone_profile,
            commands::set_default_profile,
            commands::delete_profile,
            commands::export_profile,
            commands::import_profile,
            // Mods
            commands::has_curseforge_api_key,
            commands::set_curseforge_api_key,
            commands::search_mods,
            commands::get_mod_versions,
            commands::install_mod,
            commands::list_installed_mods,
            commands::toggle_mod,
            commands::remove_mod,
            commands::check_mod_conflicts,
            commands::update_all_mods,
            // Modpacks
            commands::list_modpacks,
            commands::create_modpack,
            commands::import_mrpack,
            commands::import_curseforge_pack,
            commands::export_mrpack,
            commands::duplicate_modpack,
            commands::delete_modpack,
            // Resource Packs & Shaders
            commands::list_resource_packs,
            commands::import_resource_pack,
            commands::toggle_resource_pack,
            commands::remove_resource_pack,
            commands::list_shaders,
            commands::check_shader_dependency,
            commands::search_shaders,
            commands::install_shader,
            commands::import_local_shader,
            commands::remove_shader,
            // Performance Lab
            commands::list_performance_presets,
            commands::preview_performance_diff,
            commands::apply_performance_preset,
            commands::apply_max_fps_to_profile,
            // PvP Client
            commands::list_pvp_presets,
            commands::save_pvp_preset,
            commands::delete_pvp_preset,
            commands::sync_pvp_config_to_profile,
            // Cosmetics
            commands::list_cosmetics,
            commands::import_custom_cape,
            commands::equip_cosmetic,
            commands::remove_cosmetic,
            commands::set_active_skin,
            commands::clear_active_skin,
            commands::set_cape_enabled,
            commands::get_cape_enabled,
            // Servers
            commands::list_servers,
            commands::add_server,
            commands::update_server,
            commands::delete_server,
            commands::toggle_server_favorite,
            commands::ping_server,
            commands::export_servers_json,
            commands::import_servers_json,
            // Media
            commands::list_screenshots,
            commands::list_replays,
            commands::backup_profile_media,
            // Downloads
            commands::list_downloads,
            commands::cancel_download,
            commands::pause_download,
            commands::retry_download,
            commands::clear_completed_downloads,
            // Crash Analyzer
            commands::scan_crash_reports,
            commands::list_crash_reports,
            commands::export_crash_report,
            // Settings & Updater
            commands::get_settings,
            commands::save_settings,
            commands::reset_settings,
            commands::clear_launcher_cache,
            commands::backup_launcher_database,
            commands::get_update_public_key_status,
            commands::set_update_public_key,
            commands::check_for_updates,
            commands::download_and_stage_update,
            commands::get_discord_rpc_status,
            commands::reconnect_discord_rpc,
            commands::set_discord_activity,
            commands::set_discord_idle,
        ])
        .run(tauri::generate_context!())
        .expect("error while running JABAZ Client");
}
