import { invoke } from '@tauri-apps/api/core';
import { open as openDialog, save as saveDialog, type OpenDialogOptions, type SaveDialogOptions } from '@tauri-apps/plugin-dialog';
import { openUrl as openExternalTauriUrl } from '@tauri-apps/plugin-opener';
import type {
  AccountSummary,
  ActiveGameSession,
  CosmeticItem,
  CrashReportItem,
  CreateProfileInput,
  DeviceCodeChallenge,
  DiscordRpcStatus,
  DownloadTask,
  InstallationRecord,
  InstalledMod,
  InstallReport,
  JavaCompatibility,
  JavaRuntime,
  LauncherSettings,
  LoaderVersionEntry,
  MediaItem,
  ModConflictWarning,
  ModpackRecord,
  ModSearchHit,
  ModVersionInfo,
  PerformancePreset,
  Profile,
  PvpClientConfig,
  PvpPresetRecord,
  RepairReport,
  ResourcePackItem,
  ServerEntry,
  ServerPingResult,
  SettingChange,
  ShaderDependencyStatus,
  ShaderPackItem,
  SignedUpdateManifest,
  StagedUpdate,
  StorageSummary,
  SystemResources,
  UpdateCheckResult,
  VersionCatalog,
} from '@/types';

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export function extractErrorMessage(err: unknown): string {
  if (typeof err === 'string') return err;
  if (err && typeof err === 'object') {
    const obj = err as Record<string, unknown>;
    if (typeof obj.message === 'string') return obj.message;
  }
  return 'An unexpected error occurred.';
}

async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  if (!isTauriRuntime()) {
    throw new Error(
      `Desktop backend unavailable outside Tauri window (command: ${cmd}). Run via "npm run tauri dev" or the installed JABAZ Launcher executable.`
    );
  }
  return invoke<T>(cmd, args);
}

export const api = {
  // System
  getSystemResources: () => call<SystemResources>('get_system_resources'),
  getStorageSummary: () => call<StorageSummary>('get_storage_summary'),
  openFolderInOs: (path: string) => call<void>('open_folder_in_os', { path }),

  // Auth
  listAccounts: () => call<AccountSummary[]>('list_accounts'),
  getMsClientIdStatus: () => call<boolean>('get_ms_client_id_status'),
  setMsClientId: (clientId: string) => call<void>('set_ms_client_id', { clientId }),
  startMicrosoftLogin: () => call<DeviceCodeChallenge>('start_microsoft_login'),
  completeMicrosoftLogin: (deviceCode: string, interval: number) =>
    call<AccountSummary>('complete_microsoft_login', { deviceCode, interval }),
  cancelMicrosoftLogin: () => call<void>('cancel_microsoft_login'),
  refreshAccount: (accountId: string) => call<AccountSummary>('refresh_account', { accountId }),
  setActiveAccount: (accountId: string) => call<void>('set_active_account', { accountId }),
  logoutAccount: (accountId: string) => call<void>('logout_account', { accountId }),
  createOfflineAccount: (username: string) =>
    call<AccountSummary>('create_offline_account', { username }),
  loginCracked: (username: string) =>
    call<AccountSummary>('create_offline_account', { username }),

  // Versions & Engine
  fetchVersionManifest: (forceRefresh: boolean) =>
    call<VersionCatalog>('fetch_version_manifest', { forceRefresh }),
  listLoaderVersions: (mcVersion: string, loader: string) =>
    call<LoaderVersionEntry[]>('list_loader_versions', { mcVersion, loader }),
  listInstallations: () => call<InstallationRecord[]>('list_installations'),
  installMinecraftVersion: (mcVersion: string, loader: string, loaderVersion?: string) =>
    call<InstallReport>('install_minecraft_version', { mcVersion, loader, loaderVersion }),
  repairInstallation: (mcVersion: string) =>
    call<RepairReport>('repair_installation', { mcVersion }),
  launchProfile: (profileId: string, quickConnect?: string) =>
    call<ActiveGameSession>('launch_profile', { profileId, quickConnect }),
  listRunningSessions: () => call<ActiveGameSession[]>('list_running_sessions'),

  // Java
  detectJavaRuntimes: () => call<JavaRuntime[]>('detect_java_runtimes'),
  checkJavaCompatibility: (mcVersion: string, metadataJavaMajor?: number) =>
    call<JavaCompatibility>('check_java_compatibility', { mcVersion, metadataJavaMajor }),
  installManagedJava: (major: number) => call<JavaRuntime>('install_managed_java', { major }),

  // Profiles
  listProfiles: () => call<Profile[]>('list_profiles'),
  createProfile: (input: CreateProfileInput) => call<Profile>('create_profile', { input }),
  updateProfile: (id: string, patch: Partial<CreateProfileInput>) =>
    call<Profile>('update_profile', { id, patch }),
  cloneProfile: (id: string, newName?: string) =>
    call<Profile>('clone_profile', { id, newName }),
  setDefaultProfile: (id: string) => call<void>('set_default_profile', { id }),
  deleteProfile: (id: string, deleteFiles: boolean) =>
    call<string | null>('delete_profile', { id, deleteFiles }),
  exportProfile: (id: string, destPath: string) =>
    call<string>('export_profile', { id, destPath }),
  importProfile: (srcPath: string) => call<Profile>('import_profile', { srcPath }),

  // Mods
  hasCurseforgeApiKey: () => call<boolean>('has_curseforge_api_key'),
  setCurseforgeApiKey: (apiKey: string) => call<void>('set_curseforge_api_key', { apiKey }),
  searchMods: (query: {
    query: string;
    game_version?: string;
    loader?: string;
    category?: string;
    provider?: string;
    project_type?: string;
    limit?: number;
    offset?: number;
  }) => call<ModSearchHit[]>('search_mods', { query }),
  getModVersions: (projectId: string, gameVersion?: string, loader?: string) =>
    call<ModVersionInfo[]>('get_mod_versions', { projectId, gameVersion, loader }),
  installMod: (profileId: string, projectId: string, versionId?: string, installDeps = true) =>
    call<InstalledMod[]>('install_mod', { profileId, projectId, versionId, installDeps }),
  listInstalledMods: (profileId: string) =>
    call<InstalledMod[]>('list_installed_mods', { profileId }),
  toggleMod: (modId: string, enabled: boolean) =>
    call<InstalledMod>('toggle_mod', { modId, enabled }),
  removeMod: (modId: string) => call<void>('remove_mod', { modId }),
  checkModConflicts: (profileId: string) =>
    call<ModConflictWarning[]>('check_mod_conflicts', { profileId }),
  updateAllMods: (profileId: string) => call<number>('update_all_mods', { profileId }),

  // Modpacks
  listModpacks: () => call<ModpackRecord[]>('list_modpacks'),
  createModpack: (input: {
    name: string;
    author?: string;
    version?: string;
    description?: string;
    minecraft_version: string;
    loader: string;
    loader_version?: string;
  }) => call<ModpackRecord>('create_modpack', { input }),
  importMrpack: (archivePath: string) => call<ModpackRecord>('import_mrpack', { archivePath }),
  importCurseforgePack: (archivePath: string) =>
    call<ModpackRecord>('import_curseforge_pack', { archivePath }),
  exportMrpack: (modpackId: string, destPath: string) =>
    call<string>('export_mrpack', { modpackId, destPath }),
  duplicateModpack: (modpackId: string) => call<ModpackRecord>('duplicate_modpack', { modpackId }),
  deleteModpack: (modpackId: string) => call<void>('delete_modpack', { modpackId }),

  // Resource Packs & Shaders
  listResourcePacks: (profileId: string) =>
    call<ResourcePackItem[]>('list_resource_packs', { profileId }),
  importResourcePack: (profileId: string, sourceZip: string) =>
    call<ResourcePackItem>('import_resource_pack', { profileId, sourceZip }),
  toggleResourcePack: (packId: string, enabled: boolean) =>
    call<void>('toggle_resource_pack', { packId, enabled }),
  removeResourcePack: (packId: string) => call<void>('remove_resource_pack', { packId }),
  listShaders: (profileId: string) => call<ShaderPackItem[]>('list_shaders', { profileId }),
  checkShaderDependency: (profileId: string) =>
    call<ShaderDependencyStatus>('check_shader_dependency', { profileId }),
  searchShaders: (query: string, gameVersion?: string) =>
    call<ModSearchHit[]>('search_shaders', { query, gameVersion }),
  installShader: (profileId: string, projectId: string) =>
    call<ShaderPackItem>('install_shader', { profileId, projectId }),
  importLocalShader: (profileId: string, sourceZip: string) =>
    call<ShaderPackItem>('import_local_shader', { profileId, sourceZip }),
  removeShader: (shaderId: string) => call<void>('remove_shader', { shaderId }),

  // Performance
  listPerformancePresets: () => call<PerformancePreset[]>('list_performance_presets'),
  previewPerformanceDiff: (profileId: string, presetId: string) =>
    call<SettingChange[]>('preview_performance_diff', { profileId, presetId }),
  applyPerformancePreset: (profileId: string, presetId: string) =>
    call<Profile>('apply_performance_preset', { profileId, presetId }),
  applyMaxFpsToProfile: (profileId: string, installMods = true) =>
    call<string>('apply_max_fps_to_profile', { profileId, installMods }),

  // PvP Client
  listPvpPresets: () => call<PvpPresetRecord[]>('list_pvp_presets'),
  savePvpPreset: (id: string | null, name: string, config: PvpClientConfig, setActive: boolean) =>
    call<PvpPresetRecord>('save_pvp_preset', { id, name, config, setActive }),
  deletePvpPreset: (id: string) => call<void>('delete_pvp_preset', { id }),
  syncPvpConfigToProfile: (profileId: string, config: PvpClientConfig) =>
    call<string>('sync_pvp_config_to_profile', { profileId, config }),

  // Cosmetics
  listCosmetics: () => call<CosmeticItem[]>('list_cosmetics'),
  importCustomCape: (name: string, sourcePath: string, accountUuid?: string) =>
    call<CosmeticItem>('import_custom_cape', { name, sourcePath, accountUuid }),
  equipCosmetic: (cosmeticId: string) => call<void>('equip_cosmetic', { cosmeticId }),
  removeCosmetic: (cosmeticId: string) => call<void>('remove_cosmetic', { cosmeticId }),
  setActiveSkin: (pngDataUrl: string, variant: string, syncMojang = false) =>
    call<AccountSummary | null>('set_active_skin', { pngDataUrl, variant, syncMojang }),
  clearActiveSkin: () => call<void>('clear_active_skin'),
  setCapeEnabled: (enabled: boolean) => call<void>('set_cape_enabled', { enabled }),
  getCapeEnabled: () => call<boolean>('get_cape_enabled'),

  // Servers
  listServers: () => call<ServerEntry[]>('list_servers'),
  addServer: (input: {
    profile_id?: string;
    name: string;
    address: string;
    port?: number;
    favorite?: boolean;
  }) => call<ServerEntry>('add_server', { input }),
  updateServer: (id: string, name: string, address: string, port: number, favorite: boolean) =>
    call<void>('update_server', { id, name, address, port, favorite }),
  deleteServer: (id: string) => call<void>('delete_server', { id }),
  toggleServerFavorite: (id: string, favorite: boolean) =>
    call<void>('toggle_server_favorite', { id, favorite }),
  pingServer: (address: string, port: number) =>
    call<ServerPingResult>('ping_server', { address, port }),
  exportServersJson: () => call<string>('export_servers_json'),
  importServersJson: (rawJson: string) => call<number>('import_servers_json', { rawJson }),

  // Media
  listScreenshots: (profileId?: string) => call<MediaItem[]>('list_screenshots', { profileId }),
  listReplays: (profileId?: string) => call<MediaItem[]>('list_replays', { profileId }),
  backupProfileMedia: (profileId: string) =>
    call<string>('backup_profile_media', { profileId }),

  // Downloads
  listDownloads: () => call<DownloadTask[]>('list_downloads'),
  cancelDownload: (id: string) => call<void>('cancel_download', { id }),
  pauseDownload: (id: string) => call<void>('pause_download', { id }),
  retryDownload: (id: string) => call<string>('retry_download', { id }),
  clearCompletedDownloads: () => call<number>('clear_completed_downloads'),

  // Crashes
  scanCrashReports: () => call<CrashReportItem[]>('scan_crash_reports'),
  listCrashReports: () => call<CrashReportItem[]>('list_crash_reports'),
  exportCrashReport: (reportId: string, destPath: string) =>
    call<string>('export_crash_report', { reportId, destPath }),

  // Settings & Updater
  getSettings: () => call<LauncherSettings>('get_settings'),
  saveSettings: (settings: LauncherSettings) =>
    call<LauncherSettings>('save_settings', { settings }),
  resetSettings: () => call<LauncherSettings>('reset_settings'),
  clearLauncherCache: () => call<number>('clear_launcher_cache'),
  backupLauncherDatabase: () => call<string>('backup_launcher_database'),
  getUpdatePublicKeyStatus: () => call<boolean>('get_update_public_key_status'),
  setUpdatePublicKey: (pubKeyHex: string) =>
    call<void>('set_update_public_key', { pubKeyHex }),
  checkForUpdates: () => call<UpdateCheckResult>('check_for_updates'),
  downloadAndStageUpdate: (manifest: SignedUpdateManifest) =>
    call<StagedUpdate>('download_and_stage_update', { manifest }),

  // Discord Rich Presence
  getDiscordRpcStatus: () => call<DiscordRpcStatus>('get_discord_rpc_status'),
  reconnectDiscordRpc: () => call<DiscordRpcStatus>('reconnect_discord_rpc'),
  setDiscordActivity: (details: string, activityState: string) =>
    call<void>('set_discord_activity', { details, activityState }),
  setDiscordIdle: () => call<void>('set_discord_idle'),
};

export async function pickFile(options?: OpenDialogOptions): Promise<string | null> {
  if (!isTauriRuntime()) {
    throw new Error('File picker is only available inside the JABAZ Client desktop app.');
  }
  const res = await openDialog(options);
  return typeof res === 'string' ? res : null;
}

export async function saveFile(options?: SaveDialogOptions): Promise<string | null> {
  if (!isTauriRuntime()) {
    throw new Error('Save dialog is only available inside the JABAZ Client desktop app.');
  }
  const res = await saveDialog(options);
  return typeof res === 'string' ? res : null;
}

export async function openExternalUrl(url: string): Promise<void> {
  if (isTauriRuntime()) {
    await openExternalTauriUrl(url);
  } else if (typeof window !== 'undefined') {
    window.open(url, '_blank', 'noopener,noreferrer');
  }
}
