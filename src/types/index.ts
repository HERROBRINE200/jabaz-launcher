export interface SystemResources {
  os_name: string;
  os_version: string;
  cpu_brand: string;
  cpu_cores: number;
  cpu_usage_percent: number;
  total_memory_mb: number;
  used_memory_mb: number;
  available_memory_mb: number;
  disk_total_gb: number;
  disk_available_gb: number;
  architecture: string;
}

export interface StorageSummary {
  cache_bytes: number;
  downloads_bytes: number;
  backups_bytes: number;
  instances_bytes: number;
  total_bytes: number;
  root_dir: string;
}

export interface AccountSummary {
  id: string;
  uuid: string;
  username: string;
  account_type: 'microsoft' | 'cracked' | string;
  skin_url: string | null;
  cape_url: string | null;
  is_active: boolean;
  entitlement_verified: boolean;
  expires_at: string | null;
  session_expired: boolean;
  created_at: string;
}

export interface DeviceCodeChallenge {
  device_code: string;
  user_code: string;
  verification_uri: string;
  expires_in: number;
  interval: number;
  message: string;
}

export interface VersionSummary {
  id: string;
  type: string;
  url: string;
  sha1: string | null;
  releaseTime: string;
  installed: boolean;
  java_major: number | null;
}

export interface VersionCatalog {
  latest: { release: string; snapshot: string };
  versions: VersionSummary[];
}

export interface LoaderVersionEntry {
  version: string;
  stable: boolean;
  loader: string;
}

export interface InstallationRecord {
  id: string;
  version_id: string;
  loader: string;
  loader_version: string | null;
  install_dir: string;
  status: string;
  client_sha1: string | null;
  total_files: number;
  verified_files: number;
  installed_at: string | null;
  last_verified_at: string | null;
}

export interface InstallReport {
  installation: InstallationRecord;
  effective_version_id: string;
  libraries_verified: number;
  assets_verified: number;
  message: string;
}

export interface RepairReport {
  version_id: string;
  checked_files: number;
  corrupted_or_missing: number;
  repaired_files: number;
  status: string;
}

export interface ActiveGameSession {
  profile_id: string;
  profile_name: string;
  pid: number;
  started_at: string;
  version_id: string;
}

export interface JavaRuntime {
  path: string;
  version: string;
  major: number;
  vendor: string;
  arch: string;
  is_managed: boolean;
  is_64bit: boolean;
}

export interface JavaCompatibility {
  required_major: number;
  compatible_runtimes: JavaRuntime[];
  recommended_path: string | null;
  message: string;
}

export interface Profile {
  id: string;
  name: string;
  icon: string;
  minecraft_version: string;
  loader: string;
  loader_version: string | null;
  java_path: string | null;
  ram_min_mb: number;
  ram_max_mb: number;
  resolution_width: number;
  resolution_height: number;
  fullscreen: boolean;
  jvm_args: string;
  game_dir: string;
  is_default: boolean;
  performance_preset: string;
  notes: string;
  last_played_at: string | null;
  play_time_seconds: number;
  created_at: string;
  updated_at: string;
}

export interface CreateProfileInput {
  name: string;
  icon?: string;
  minecraft_version: string;
  loader: string;
  loader_version?: string;
  java_path?: string;
  ram_min_mb?: number;
  ram_max_mb?: number;
  resolution_width?: number;
  resolution_height?: number;
  fullscreen?: boolean;
  jvm_args?: string;
  performance_preset?: string;
  notes?: string;
}

export interface ModSearchHit {
  project_id: string;
  slug: string;
  title: string;
  description: string;
  author: string;
  downloads: number;
  icon_url: string | null;
  categories: string[];
  latest_version: string | null;
  provider: string;
}

export interface ModDependencyRef {
  project_id: string | null;
  version_id: string | null;
  dependency_type: string;
}

export interface ModVersionInfo {
  id: string;
  name: string;
  version_number: string;
  game_versions: string[];
  loaders: string[];
  date_published: string;
  downloads: number;
  file_name: string;
  file_url: string;
  file_sha1: string | null;
  dependencies: ModDependencyRef[];
}

export interface InstalledMod {
  id: string;
  profile_id: string;
  project_id: string | null;
  version_id: string | null;
  provider: string;
  name: string;
  slug: string | null;
  version_number: string;
  file_name: string;
  file_sha1: string | null;
  enabled: boolean;
  description: string;
  icon_url: string | null;
  dependencies: ModDependencyRef[];
  installed_at: string;
  updated_at: string;
}

export interface ModConflictWarning {
  severity: string;
  title: string;
  detail: string;
  affected_mods: string[];
}

export interface ModpackRecord {
  id: string;
  profile_id: string;
  name: string;
  author: string;
  version: string;
  description: string;
  source_format: string;
  source_project_id: string | null;
  minecraft_version: string;
  loader: string;
  loader_version: string | null;
  missing_deps: string[];
  created_at: string;
  updated_at: string;
}

export interface ResourcePackItem {
  id: string;
  profile_id: string;
  name: string;
  file_name: string;
  pack_format: number | null;
  supported_versions: string;
  description: string;
  preview_data_url: string | null;
  enabled: boolean;
  compatible: boolean;
  installed_at: string;
}

export interface ShaderPackItem {
  id: string;
  profile_id: string;
  project_id: string | null;
  version_id: string | null;
  provider: string;
  name: string;
  file_name: string;
  description: string;
  enabled: boolean;
  installed_at: string;
}

export interface ShaderDependencyStatus {
  has_shader_loader: boolean;
  detected_loader_mod: string | null;
  message: string;
}

export interface PerformancePreset {
  id: string;
  name: string;
  summary: string;
  ram_min_mb: number;
  ram_max_mb: number;
  jvm_args: string;
  render_distance_suggestion: number;
  simulation_distance_suggestion: number;
  graphics_guidance: string[];
  background_tips: string[];
  recommended_mods: string[];
}

export interface SettingChange {
  field: string;
  current_value: string;
  proposed_value: string;
  rationale: string;
}

export interface HudModuleConfig {
  id: string;
  label: string;
  enabled: boolean;
  x: number;
  y: number;
  scale: number;
  opacity: number;
}

export interface CrosshairConfig {
  enabled: boolean;
  shape: string;
  size: number;
  thickness: number;
  gap: number;
  color: string;
  outline_enabled: boolean;
  outline_color: string;
  dynamic_movement: boolean;
}

export interface KeystrokesConfig {
  enabled: boolean;
  show_wasd: boolean;
  show_mouse_buttons: boolean;
  show_space: boolean;
  show_cps: boolean;
  custom_keys: string[];
  active_color: string;
  background_color: string;
  x: number;
  y: number;
}

export interface PvpClientConfig {
  profile_name: string;
  hud_modules: HudModuleConfig[];
  crosshair: CrosshairConfig;
  keystrokes: KeystrokesConfig;
  animations: {
    smooth_sneak: boolean;
    item_pickup_pop: boolean;
    tab_list_fade: boolean;
    inventory_blur: boolean;
  };
  keybinds: { action: string; key: string }[];
}

export interface PvpPresetRecord {
  id: string;
  name: string;
  is_active: boolean;
  config: PvpClientConfig;
  updated_at: string;
}

export interface CosmeticItem {
  id: string;
  account_uuid: string | null;
  name: string;
  category: string;
  asset_path: string | null;
  preview_key: string | null;
  preview_data_url: string | null;
  equipped: boolean;
  requires_mod_sync: boolean;
  visibility_notice: string;
  created_at: string;
}

export interface ServerEntry {
  id: string;
  profile_id: string | null;
  name: string;
  address: string;
  port: number;
  favorite: boolean;
  icon_base64: string | null;
  last_joined_at: string | null;
  created_at: string;
}

export interface ServerPingResult {
  online: boolean;
  latency_ms: number | null;
  motd: string | null;
  version_name: string | null;
  players_online: number | null;
  players_max: number | null;
  favicon: string | null;
  error: string | null;
}

export interface MediaItem {
  id: string;
  profile_id: string;
  profile_name: string;
  kind: string;
  file_name: string;
  file_path: string;
  size_bytes: number;
  modified_at: string;
  preview_data_url: string | null;
}

export interface DownloadTask {
  id: string;
  label: string;
  url: string;
  dest_path: string;
  expected_hash: string | null;
  status: 'queued' | 'downloading' | 'paused' | 'verifying' | 'completed' | 'failed' | 'cancelled';
  bytes_downloaded: number;
  total_bytes: number | null;
  speed_bps: number;
  eta_seconds: number | null;
  attempts: number;
  error_message: string | null;
  created_at: string;
  updated_at: string;
}

export interface CrashReportItem {
  id: string;
  profile_id: string | null;
  file_name: string;
  file_path: string;
  summary: string;
  likely_cause: string;
  confidence: 'likely' | 'possible' | 'unknown';
  suggestions: string[];
  java_version: string | null;
  minecraft_version: string | null;
  excerpt: string;
  detected_at: string;
}

export interface LauncherSettings {
  theme: string;
  language: string;
  startup_behavior: string;
  auto_check_updates: boolean;
  release_channel: string;
  notifications_enabled: boolean;
  download_dir: string;
  minecraft_dir: string;
  max_concurrent_downloads: number;
  default_java_path: string;
  default_ram_min_mb: number;
  default_ram_max_mb: number;
  default_resolution_width: number;
  default_resolution_height: number;
  default_fullscreen: boolean;
  default_jvm_args: string;
  glass_intensity: number;
  background_effects: boolean;
  accent_color: string;
  sidebar_collapsed: boolean;
  animation_intensity: string;
  reduce_motion: boolean;
  update_manifest_url: string;
  discord_rpc_enabled: boolean;
  discord_rpc_app_id: string;
  discord_rpc_show_profile: boolean;
  discord_rpc_show_idle: boolean;
  discord_rpc_large_image_key: string;
}

export interface DiscordRpcStatus {
  enabled: boolean;
  app_id_configured: boolean;
  connected: boolean;
  current_details: string | null;
  current_state: string | null;
  last_error: string | null;
}

export interface SignedUpdateManifest {
  format_version: number;
  channel: string;
  version: string;
  published_at: string;
  changelog: string;
  artifact_name: string;
  artifact_url: string;
  expected_size_bytes: number;
  sha256: string;
  signature_hex: string;
  min_supported_version?: string | null;
}

export interface StagedUpdate {
  version: string;
  staged_path: string;
  sha256: string;
  size_bytes: number;
  rollback_marker: string;
  verified: boolean;
}

export interface UpdateCheckResult {
  current_version: string;
  channel: string;
  status: 'up_to_date' | 'update_available' | 'not_configured' | 'error' | 'unsigned_rejected';
  latest_version: string | null;
  changelog: string | null;
  download_url: string | null;
  artifact_name: string | null;
  expected_size_bytes: number | null;
  sha256: string | null;
  signature_hex: string | null;
  signature_verified: boolean;
  message: string;
}
