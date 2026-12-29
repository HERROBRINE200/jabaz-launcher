use crate::error::{LauncherError, Result};
use crate::modules::authentication_manager::{AccountSummary, DeviceCodeChallenge};
use crate::modules::cosmetic_manager::CosmeticItem;
use crate::modules::crash_analyzer::CrashReportItem;
use crate::modules::download_engine::DownloadTask;
use crate::modules::fabric_manager::LoaderVersionEntry;
use crate::modules::java_manager::{JavaCompatibility, JavaRuntime};
use crate::modules::media_manager::MediaItem;
use crate::modules::minecraft_manager::{
    ActiveGameSession, InstallReport, InstallationRecord, RepairReport,
};
use crate::modules::mod_manager::{
    InstalledMod, ModConflictWarning, ModSearchHit, ModSearchQuery, ModVersionInfo,
};
use crate::modules::modpack_manager::{CreateModpackInput, ModpackRecord};
use crate::modules::performance_engine::{PerformancePreset, SettingChange, SystemResources};
use crate::modules::profile_manager::{CreateProfileInput, Profile, UpdateProfileInput};
use crate::modules::pvp_client::{PvpClientConfig, PvpPresetRecord};
use crate::modules::resourcepack_manager::ResourcePackItem;
use crate::modules::server_manager::{CreateServerInput, ServerEntry, ServerPingResult};
use crate::modules::settings_manager::{LauncherSettings, StorageSummary};
use crate::modules::shader_manager::{ShaderDependencyStatus, ShaderPackItem};
use crate::modules::update_manager::UpdateCheckResult;
use crate::modules::version_manager::VersionCatalog;
use crate::state::AppState;
use std::path::PathBuf;
use tauri::{AppHandle, State};

// ---------- System & Dashboard ----------

#[tauri::command]
pub fn get_system_resources(state: State<'_, AppState>) -> SystemResources {
    state.performance.get_system_resources()
}

#[tauri::command]
pub fn get_storage_summary(state: State<'_, AppState>) -> StorageSummary {
    state.settings.storage_summary()
}

#[tauri::command]
pub fn open_folder_in_os(path: String) -> Result<()> {
    if path.contains('\0') {
        return Err(LauncherError::Security("Invalid path character".into()));
    }
    let p = PathBuf::from(&path);
    if !p.exists() || !p.is_dir() {
        return Err(LauncherError::NotFound(format!(
            "Directory does not exist: {path}"
        )));
    }
    let canon = std::fs::canonicalize(&p)?;
    #[cfg(target_os = "windows")]
    std::process::Command::new("explorer").arg(&canon).spawn()?;
    #[cfg(target_os = "macos")]
    std::process::Command::new("open").arg(&canon).spawn()?;
    #[cfg(target_os = "linux")]
    std::process::Command::new("xdg-open").arg(&canon).spawn()?;
    Ok(())
}

// ---------- Authentication ----------

#[tauri::command]
pub fn list_accounts(state: State<'_, AppState>) -> Result<Vec<AccountSummary>> {
    state.auth.list_accounts()
}

#[tauri::command]
pub fn get_ms_client_id_status(state: State<'_, AppState>) -> bool {
    state.auth.get_client_id().is_some()
}

#[tauri::command]
pub fn set_ms_client_id(state: State<'_, AppState>, client_id: String) -> Result<()> {
    state.auth.set_client_id(&client_id)
}

#[tauri::command]
pub async fn start_microsoft_login(state: State<'_, AppState>) -> Result<DeviceCodeChallenge> {
    state.auth.start_device_code_login().await
}

#[tauri::command]
pub async fn complete_microsoft_login(
    state: State<'_, AppState>,
    device_code: String,
    interval: u64,
) -> Result<AccountSummary> {
    state
        .auth
        .complete_device_code_login(&device_code, interval)
        .await
}

#[tauri::command]
pub fn cancel_microsoft_login(state: State<'_, AppState>) {
    state.auth.cancel_login();
}

#[tauri::command]
pub async fn refresh_account(
    state: State<'_, AppState>,
    account_id: String,
) -> Result<AccountSummary> {
    state.auth.refresh_account(&account_id).await
}

#[tauri::command]
pub fn set_active_account(state: State<'_, AppState>, account_id: String) -> Result<()> {
    state.auth.set_active_account(&account_id)
}

#[tauri::command]
pub fn logout_account(state: State<'_, AppState>, account_id: String) -> Result<()> {
    state.auth.logout_account(&account_id)
}

#[tauri::command]
pub fn create_offline_account(
    state: State<'_, AppState>,
    username: String,
) -> Result<AccountSummary> {
    state.auth.create_offline_account(&username)
}

// ---------- Versions, Loaders & Minecraft Engine ----------

#[tauri::command]
pub async fn fetch_version_manifest(
    state: State<'_, AppState>,
    force_refresh: bool,
) -> Result<VersionCatalog> {
    state.versions.fetch_manifest(force_refresh).await
}

#[tauri::command]
pub async fn list_loader_versions(
    state: State<'_, AppState>,
    mc_version: String,
    loader: String,
) -> Result<Vec<LoaderVersionEntry>> {
    match loader.to_ascii_lowercase().as_str() {
        "fabric" => state.fabric.list_loader_versions(&mc_version).await,
        "quilt" => state.quilt.list_loader_versions(&mc_version).await,
        "forge" => state.forge.list_loader_versions(&mc_version).await,
        "neoforge" => state.neoforge.list_loader_versions(&mc_version).await,
        "vanilla" => Ok(vec![]),
        other => Err(LauncherError::Validation(format!(
            "Unsupported loader: {other}"
        ))),
    }
}

#[tauri::command]
pub fn list_installations(state: State<'_, AppState>) -> Result<Vec<InstallationRecord>> {
    state.minecraft.list_installations()
}

#[tauri::command]
pub async fn install_minecraft_version(
    app: AppHandle,
    state: State<'_, AppState>,
    mc_version: String,
    loader: String,
    loader_version: Option<String>,
) -> Result<InstallReport> {
    state
        .minecraft
        .install_version(&mc_version, &loader, loader_version.as_deref(), Some(&app))
        .await
}

#[tauri::command]
pub async fn repair_installation(
    app: AppHandle,
    state: State<'_, AppState>,
    mc_version: String,
) -> Result<RepairReport> {
    state
        .minecraft
        .repair_installation(&mc_version, Some(&app))
        .await
}

#[tauri::command]
pub async fn launch_profile(
    app: AppHandle,
    state: State<'_, AppState>,
    profile_id: String,
    quick_connect: Option<String>,
) -> Result<ActiveGameSession> {
    let profile = state.profiles.get_profile(&profile_id)?;
    let game_dir = PathBuf::from(&profile.game_dir);
    let _ = std::fs::create_dir_all(&game_dir);
    crate::modules::minecraft_manager::seed_high_fps_options(&game_dir);
    let _ = state.cosmetics.sync_cosmetics_resource_pack(&game_dir);

    let session = state
        .minecraft
        .launch_profile(&profile, &state.auth, quick_connect, Some(&app))
        .await?;
    let rpc = state.discord_rpc.clone();
    let pname = profile.name.clone();
    let mc_ver = profile.minecraft_version.clone();
    let loader = profile.loader.clone();
    std::thread::spawn(move || {
        rpc.set_playing(&pname, &mc_ver, &loader);
    });
    Ok(session)
}

#[tauri::command]
pub fn list_running_sessions(state: State<'_, AppState>) -> Vec<ActiveGameSession> {
    state.minecraft.list_running_sessions()
}

// ---------- Java Manager ----------

#[tauri::command]
pub fn detect_java_runtimes(state: State<'_, AppState>) -> Vec<JavaRuntime> {
    state.java.detect_runtimes()
}

#[tauri::command]
pub fn check_java_compatibility(
    state: State<'_, AppState>,
    mc_version: String,
    metadata_java_major: Option<u32>,
) -> JavaCompatibility {
    state
        .java
        .check_compatibility(&mc_version, metadata_java_major)
}

#[tauri::command]
pub async fn install_managed_java(
    app: AppHandle,
    state: State<'_, AppState>,
    major: u32,
) -> Result<JavaRuntime> {
    state
        .java
        .install_managed_runtime(major, &state.downloader, Some(&app))
        .await
}

// ---------- Profiles ----------

#[tauri::command]
pub fn list_profiles(state: State<'_, AppState>) -> Result<Vec<Profile>> {
    state.profiles.list_profiles()
}

#[tauri::command]
pub fn create_profile(state: State<'_, AppState>, input: CreateProfileInput) -> Result<Profile> {
    state.profiles.create_profile(input)
}

#[tauri::command]
pub fn update_profile(
    state: State<'_, AppState>,
    id: String,
    patch: UpdateProfileInput,
) -> Result<Profile> {
    state.profiles.update_profile(&id, patch)
}

#[tauri::command]
pub fn clone_profile(
    state: State<'_, AppState>,
    id: String,
    new_name: Option<String>,
) -> Result<Profile> {
    state.profiles.clone_profile(&id, new_name)
}

#[tauri::command]
pub fn set_default_profile(state: State<'_, AppState>, id: String) -> Result<()> {
    state.profiles.set_default(&id)
}

#[tauri::command]
pub fn delete_profile(
    state: State<'_, AppState>,
    id: String,
    delete_files: bool,
) -> Result<Option<String>> {
    state.profiles.delete_profile(&id, delete_files)
}

#[tauri::command]
pub fn export_profile(state: State<'_, AppState>, id: String, dest_path: String) -> Result<String> {
    let p = state
        .profiles
        .export_profile_manifest(&id, &PathBuf::from(dest_path))?;
    Ok(p.to_string_lossy().to_string())
}

#[tauri::command]
pub fn import_profile(state: State<'_, AppState>, src_path: String) -> Result<Profile> {
    state
        .profiles
        .import_profile_manifest(&PathBuf::from(src_path))
}

// ---------- Mods ----------

#[tauri::command]
pub fn has_curseforge_api_key(state: State<'_, AppState>) -> bool {
    state.mods.has_curseforge_api_key()
}

#[tauri::command]
pub fn set_curseforge_api_key(state: State<'_, AppState>, api_key: String) -> Result<()> {
    state.mods.set_curseforge_api_key(&api_key)
}

#[tauri::command]
pub async fn search_mods(
    state: State<'_, AppState>,
    query: ModSearchQuery,
) -> Result<Vec<ModSearchHit>> {
    state.mods.search_mods(query).await
}

#[tauri::command]
pub async fn get_mod_versions(
    state: State<'_, AppState>,
    project_id: String,
    game_version: Option<String>,
    loader: Option<String>,
) -> Result<Vec<ModVersionInfo>> {
    state
        .mods
        .get_modrinth_versions(&project_id, game_version.as_deref(), loader.as_deref())
        .await
}

#[tauri::command]
pub async fn install_mod(
    app: AppHandle,
    state: State<'_, AppState>,
    profile_id: String,
    project_id: String,
    version_id: Option<String>,
    install_deps: bool,
) -> Result<Vec<InstalledMod>> {
    state
        .mods
        .install_modrinth_mod(
            &profile_id,
            &project_id,
            version_id.as_deref(),
            install_deps,
            Some(&app),
        )
        .await
}

#[tauri::command]
pub fn list_installed_mods(
    state: State<'_, AppState>,
    profile_id: String,
) -> Result<Vec<InstalledMod>> {
    state.mods.list_installed_mods(&profile_id)
}

#[tauri::command]
pub fn toggle_mod(
    state: State<'_, AppState>,
    mod_id: String,
    enabled: bool,
) -> Result<InstalledMod> {
    state.mods.toggle_mod(&mod_id, enabled)
}

#[tauri::command]
pub fn remove_mod(state: State<'_, AppState>, mod_id: String) -> Result<()> {
    state.mods.remove_mod(&mod_id)
}

#[tauri::command]
pub fn check_mod_conflicts(
    state: State<'_, AppState>,
    profile_id: String,
) -> Result<Vec<ModConflictWarning>> {
    state.mods.check_conflicts(&profile_id)
}

#[tauri::command]
pub async fn update_all_mods(
    app: AppHandle,
    state: State<'_, AppState>,
    profile_id: String,
) -> Result<usize> {
    state.mods.update_all_mods(&profile_id, Some(&app)).await
}

// ---------- Modpacks ----------

#[tauri::command]
pub fn list_modpacks(state: State<'_, AppState>) -> Result<Vec<ModpackRecord>> {
    state.modpacks.list_modpacks()
}

#[tauri::command]
pub fn create_modpack(
    state: State<'_, AppState>,
    input: CreateModpackInput,
) -> Result<ModpackRecord> {
    state.modpacks.create_custom_modpack(input)
}

#[tauri::command]
pub async fn import_mrpack(
    app: AppHandle,
    state: State<'_, AppState>,
    archive_path: String,
) -> Result<ModpackRecord> {
    state
        .modpacks
        .import_mrpack(&PathBuf::from(archive_path), Some(&app))
        .await
}

#[tauri::command]
pub fn import_curseforge_pack(
    state: State<'_, AppState>,
    archive_path: String,
) -> Result<ModpackRecord> {
    state
        .modpacks
        .import_curseforge_zip(&PathBuf::from(archive_path))
}

#[tauri::command]
pub fn export_mrpack(
    state: State<'_, AppState>,
    modpack_id: String,
    dest_path: String,
) -> Result<String> {
    let p = state
        .modpacks
        .export_mrpack(&modpack_id, &PathBuf::from(dest_path))?;
    Ok(p.to_string_lossy().to_string())
}

#[tauri::command]
pub fn duplicate_modpack(state: State<'_, AppState>, modpack_id: String) -> Result<ModpackRecord> {
    state.modpacks.duplicate_modpack(&modpack_id)
}

#[tauri::command]
pub fn delete_modpack(state: State<'_, AppState>, modpack_id: String) -> Result<()> {
    state.modpacks.delete_modpack(&modpack_id)
}

// ---------- Resource Packs & Shaders ----------

#[tauri::command]
pub fn list_resource_packs(
    state: State<'_, AppState>,
    profile_id: String,
) -> Result<Vec<ResourcePackItem>> {
    state.resourcepacks.list_packs(&profile_id)
}

#[tauri::command]
pub fn import_resource_pack(
    state: State<'_, AppState>,
    profile_id: String,
    source_zip: String,
) -> Result<ResourcePackItem> {
    state
        .resourcepacks
        .import_pack(&profile_id, &PathBuf::from(source_zip))
}

#[tauri::command]
pub fn toggle_resource_pack(
    state: State<'_, AppState>,
    pack_id: String,
    enabled: bool,
) -> Result<()> {
    state.resourcepacks.toggle_pack(&pack_id, enabled)
}

#[tauri::command]
pub fn remove_resource_pack(state: State<'_, AppState>, pack_id: String) -> Result<()> {
    state.resourcepacks.remove_pack(&pack_id)
}

#[tauri::command]
pub fn list_shaders(state: State<'_, AppState>, profile_id: String) -> Result<Vec<ShaderPackItem>> {
    state.shaders.list_shaders(&profile_id)
}

#[tauri::command]
pub fn check_shader_dependency(
    state: State<'_, AppState>,
    profile_id: String,
) -> Result<ShaderDependencyStatus> {
    state.shaders.check_shader_loader_dependency(&profile_id)
}

#[tauri::command]
pub async fn search_shaders(
    state: State<'_, AppState>,
    query: String,
    game_version: Option<String>,
) -> Result<Vec<ModSearchHit>> {
    state.shaders.search_shaders(&query, game_version).await
}

#[tauri::command]
pub async fn install_shader(
    app: AppHandle,
    state: State<'_, AppState>,
    profile_id: String,
    project_id: String,
) -> Result<ShaderPackItem> {
    state
        .shaders
        .install_modrinth_shader(&profile_id, &project_id, Some(&app))
        .await
}

#[tauri::command]
pub fn import_local_shader(
    state: State<'_, AppState>,
    profile_id: String,
    source_zip: String,
) -> Result<ShaderPackItem> {
    state
        .shaders
        .import_local_shader(&profile_id, &PathBuf::from(source_zip))
}

#[tauri::command]
pub fn remove_shader(state: State<'_, AppState>, shader_id: String) -> Result<()> {
    state.shaders.remove_shader(&shader_id)
}

// ---------- Performance Lab ----------

#[tauri::command]
pub fn list_performance_presets(state: State<'_, AppState>) -> Vec<PerformancePreset> {
    state.performance.list_presets()
}

#[tauri::command]
pub fn preview_performance_diff(
    state: State<'_, AppState>,
    profile_id: String,
    preset_id: String,
) -> Result<Vec<SettingChange>> {
    let profile = state.profiles.get_profile(&profile_id)?;
    state.performance.preview_preset_diff(&profile, &preset_id)
}

#[tauri::command]
pub fn apply_performance_preset(
    state: State<'_, AppState>,
    profile_id: String,
    preset_id: String,
) -> Result<Profile> {
    let preset = state
        .performance
        .list_presets()
        .into_iter()
        .find(|p| p.id == preset_id)
        .ok_or_else(|| LauncherError::NotFound("Performance preset not found".into()))?;
    state.profiles.update_profile(
        &profile_id,
        UpdateProfileInput {
            name: None,
            icon: None,
            minecraft_version: None,
            loader: None,
            loader_version: None,
            java_path: None,
            ram_min_mb: Some(preset.ram_min_mb),
            ram_max_mb: Some(preset.ram_max_mb),
            resolution_width: None,
            resolution_height: None,
            fullscreen: None,
            jvm_args: Some(preset.jvm_args),
            performance_preset: Some(preset.id),
            notes: None,
        },
    )
}

#[tauri::command]
pub async fn apply_max_fps_to_profile(
    app: AppHandle,
    state: State<'_, AppState>,
    profile_id: String,
    install_mods: bool,
) -> Result<String> {
    let profile = state.profiles.get_profile(&profile_id)?;
    let _ = apply_performance_preset(state.clone(), profile_id.clone(), "high".into());
    crate::modules::minecraft_manager::apply_max_fps_options(&PathBuf::from(&profile.game_dir))?;

    let mut installed_names = Vec::new();
    if install_mods {
        let loader_lower = profile.loader.to_ascii_lowercase();
        let fps_slugs: &[&str] = match loader_lower.as_str() {
            "fabric" | "quilt" => &["sodium", "lithium", "ferrite-core", "entityculling"],
            "neoforge" => &["sodium", "ferrite-core", "entityculling"],
            "forge" => &["embeddium", "ferrite-core", "entityculling"],
            _ => &[],
        };
        for slug in fps_slugs {
            if let Ok(mods) = state
                .mods
                .install_modrinth_mod(&profile_id, slug, None, true, Some(&app))
                .await
            {
                for m in mods {
                    installed_names.push(m.name);
                }
            }
        }
    }

    if installed_names.is_empty() {
        Ok(
            "Applied High-FPS JVM flags + Max-FPS video settings (VSync OFF, Fast graphics)."
                .into(),
        )
    } else {
        Ok(format!(
            "Applied High-FPS JVM + video settings + installed {} FPS mod(s): {}.",
            installed_names.len(),
            installed_names.join(", ")
        ))
    }
}

// ---------- JABAZ PvP Client ----------

#[tauri::command]
pub fn list_pvp_presets(state: State<'_, AppState>) -> Result<Vec<PvpPresetRecord>> {
    state.pvp_client.list_presets()
}

#[tauri::command]
pub fn save_pvp_preset(
    state: State<'_, AppState>,
    id: Option<String>,
    name: String,
    config: PvpClientConfig,
    set_active: bool,
) -> Result<PvpPresetRecord> {
    state.pvp_client.save_preset(id, &name, &config, set_active)
}

#[tauri::command]
pub fn delete_pvp_preset(state: State<'_, AppState>, id: String) -> Result<()> {
    state.pvp_client.delete_preset(&id)
}

#[tauri::command]
pub fn sync_pvp_config_to_profile(
    state: State<'_, AppState>,
    profile_id: String,
    config: PvpClientConfig,
) -> Result<String> {
    let p = state
        .pvp_client
        .sync_config_to_profile(&profile_id, &config)?;
    Ok(p.to_string_lossy().to_string())
}

// ---------- Cosmetics ----------

#[tauri::command]
pub fn list_cosmetics(state: State<'_, AppState>) -> Result<Vec<CosmeticItem>> {
    state.cosmetics.list_cosmetics()
}

#[tauri::command]
pub fn import_custom_cape(
    state: State<'_, AppState>,
    name: String,
    source_path: String,
    account_uuid: Option<String>,
) -> Result<CosmeticItem> {
    state
        .cosmetics
        .import_custom_cape(&name, &PathBuf::from(source_path), account_uuid)
}

#[tauri::command]
pub fn equip_cosmetic(state: State<'_, AppState>, cosmetic_id: String) -> Result<()> {
    state.cosmetics.equip_cosmetic(&cosmetic_id)
}

#[tauri::command]
pub fn remove_cosmetic(state: State<'_, AppState>, cosmetic_id: String) -> Result<()> {
    state.cosmetics.remove_cosmetic(&cosmetic_id)
}

#[tauri::command]
pub async fn set_active_skin(
    state: State<'_, AppState>,
    png_data_url: String,
    variant: String,
    sync_mojang: bool,
) -> Result<Option<AccountSummary>> {
    let bytes = state.cosmetics.set_active_skin(&png_data_url, &variant)?;
    if sync_mojang {
        let updated = state.auth.upload_mojang_skin(bytes, &variant).await?;
        return Ok(Some(updated));
    }
    Ok(None)
}

#[tauri::command]
pub fn clear_active_skin(state: State<'_, AppState>) -> Result<()> {
    state.cosmetics.clear_active_skin()
}

#[tauri::command]
pub fn set_cape_enabled(state: State<'_, AppState>, enabled: bool) -> Result<()> {
    state.cosmetics.set_cape_enabled(enabled)
}

#[tauri::command]
pub fn get_cape_enabled(state: State<'_, AppState>) -> bool {
    state.cosmetics.is_cape_enabled()
}

// ---------- Servers ----------

#[tauri::command]
pub fn list_servers(state: State<'_, AppState>) -> Result<Vec<ServerEntry>> {
    state.servers.list_servers()
}

#[tauri::command]
pub fn add_server(state: State<'_, AppState>, input: CreateServerInput) -> Result<ServerEntry> {
    state.servers.add_server(input)
}

#[tauri::command]
pub fn update_server(
    state: State<'_, AppState>,
    id: String,
    name: String,
    address: String,
    port: u16,
    favorite: bool,
) -> Result<()> {
    state
        .servers
        .update_server(&id, &name, &address, port, favorite)
}

#[tauri::command]
pub fn delete_server(state: State<'_, AppState>, id: String) -> Result<()> {
    state.servers.delete_server(&id)
}

#[tauri::command]
pub fn toggle_server_favorite(
    state: State<'_, AppState>,
    id: String,
    favorite: bool,
) -> Result<()> {
    state.servers.toggle_favorite(&id, favorite)
}

#[tauri::command]
pub async fn ping_server(
    state: State<'_, AppState>,
    address: String,
    port: u16,
) -> Result<ServerPingResult> {
    let mgr = state.servers.clone();
    let res = tokio::task::spawn_blocking(move || mgr.ping_server(&address, port))
        .await
        .map_err(|e| LauncherError::Internal(e.to_string()))?;
    Ok(res)
}

#[tauri::command]
pub fn export_servers_json(state: State<'_, AppState>) -> Result<String> {
    state.servers.export_json()
}

#[tauri::command]
pub fn import_servers_json(state: State<'_, AppState>, raw_json: String) -> Result<usize> {
    state.servers.import_json(&raw_json)
}

// ---------- Media ----------

#[tauri::command]
pub fn list_screenshots(
    state: State<'_, AppState>,
    profile_id: Option<String>,
) -> Result<Vec<MediaItem>> {
    state.media.list_screenshots(profile_id.as_deref())
}

#[tauri::command]
pub fn list_replays(
    state: State<'_, AppState>,
    profile_id: Option<String>,
) -> Result<Vec<MediaItem>> {
    state.media.list_replays(profile_id.as_deref())
}

#[tauri::command]
pub fn backup_profile_media(state: State<'_, AppState>, profile_id: String) -> Result<String> {
    state.media.backup_media(&profile_id)
}

// ---------- Downloads ----------

#[tauri::command]
pub fn list_downloads(state: State<'_, AppState>) -> Result<Vec<DownloadTask>> {
    state.downloader.list_downloads()
}

#[tauri::command]
pub fn cancel_download(state: State<'_, AppState>, id: String) -> Result<()> {
    state.downloader.cancel(&id)
}

#[tauri::command]
pub fn pause_download(state: State<'_, AppState>, id: String) -> Result<()> {
    state.downloader.pause(&id)
}

#[tauri::command]
pub async fn retry_download(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
) -> Result<String> {
    let p = state.downloader.retry_task(&id, Some(&app)).await?;
    Ok(p.to_string_lossy().to_string())
}

#[tauri::command]
pub fn clear_completed_downloads(state: State<'_, AppState>) -> Result<usize> {
    state.downloader.clear_completed()
}

// ---------- Crash Analyzer ----------

#[tauri::command]
pub fn scan_crash_reports(state: State<'_, AppState>) -> Result<Vec<CrashReportItem>> {
    state.crashes.scan_all_profiles()
}

#[tauri::command]
pub fn list_crash_reports(state: State<'_, AppState>) -> Result<Vec<CrashReportItem>> {
    state.crashes.list_reports()
}

#[tauri::command]
pub fn export_crash_report(
    state: State<'_, AppState>,
    report_id: String,
    dest_path: String,
) -> Result<String> {
    let p = state
        .crashes
        .export_report(&report_id, &PathBuf::from(dest_path))?;
    Ok(p.to_string_lossy().to_string())
}

// ---------- Settings & Updater ----------

#[tauri::command]
pub fn get_settings(state: State<'_, AppState>) -> Result<LauncherSettings> {
    state.settings.load()
}

#[tauri::command]
pub fn save_settings(
    state: State<'_, AppState>,
    settings: LauncherSettings,
) -> Result<LauncherSettings> {
    state
        .downloader
        .set_max_concurrent(settings.max_concurrent_downloads);
    let saved = state.settings.save(&settings)?;
    let _ = state
        .discord_rpc
        .configure(crate::modules::discord_rpc::DiscordRpcConfig {
            enabled: saved.discord_rpc_enabled,
            app_id: saved.discord_rpc_app_id.clone(),
            show_profile: saved.discord_rpc_show_profile,
            show_idle: saved.discord_rpc_show_idle,
            large_image_key: saved.discord_rpc_large_image_key.clone(),
        });
    Ok(saved)
}

#[tauri::command]
pub fn get_discord_rpc_status(
    state: State<'_, AppState>,
) -> crate::modules::discord_rpc::DiscordRpcStatus {
    state.discord_rpc.status()
}

#[tauri::command]
pub fn reconnect_discord_rpc(
    state: State<'_, AppState>,
) -> crate::modules::discord_rpc::DiscordRpcStatus {
    state.discord_rpc.reconnect_and_sync()
}

#[tauri::command]
pub fn set_discord_activity(state: State<'_, AppState>, details: String, activity_state: String) {
    state
        .discord_rpc
        .set_launcher_activity(&details, &activity_state);
}

#[tauri::command]
pub fn set_discord_idle(state: State<'_, AppState>) {
    state.discord_rpc.set_idle_after_game();
}

#[tauri::command]
pub fn reset_settings(state: State<'_, AppState>) -> Result<LauncherSettings> {
    state.settings.reset()
}

#[tauri::command]
pub fn clear_launcher_cache(state: State<'_, AppState>) -> Result<u64> {
    state.settings.clear_cache()
}

#[tauri::command]
pub fn backup_launcher_database(state: State<'_, AppState>) -> Result<String> {
    state.settings.backup_database()
}

#[tauri::command]
pub fn get_update_public_key_status(state: State<'_, AppState>) -> bool {
    state.updater.get_public_key_hex().is_some()
}

#[tauri::command]
pub fn set_update_public_key(state: State<'_, AppState>, pub_key_hex: String) -> Result<()> {
    state.updater.set_public_key_hex(&pub_key_hex)
}

#[tauri::command]
pub async fn check_for_updates(state: State<'_, AppState>) -> Result<UpdateCheckResult> {
    let cfg = state.settings.load()?;
    state
        .updater
        .check_for_updates(&cfg.release_channel, &cfg.update_manifest_url, false)
        .await
}

#[tauri::command]
pub async fn download_and_stage_update(
    app: AppHandle,
    state: State<'_, AppState>,
    manifest: crate::modules::update_manager::SignedUpdateManifest,
) -> Result<crate::modules::update_manager::StagedUpdate> {
    let cfg = state.settings.load()?;
    state
        .updater
        .download_and_stage_update(
            &manifest,
            &cfg.release_channel,
            false,
            &state.downloader,
            Some(&app),
        )
        .await
}
