use crate::error::Result;
use crate::modules::database::Database;
use crate::modules::launcher_core::{dir_size_bytes, LauncherPaths};
use chrono::Utc;
use rusqlite::params;
use serde::{Deserialize, Serialize};
use std::fs;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LauncherSettings {
    // General
    pub theme: String,
    pub language: String,
    pub startup_behavior: String, // "dashboard" | "last_profile" | "minimized"
    pub auto_check_updates: bool,
    pub release_channel: String, // "stable" | "beta" | "developer"
    pub notifications_enabled: bool,
    // Launcher
    pub download_dir: String,
    pub minecraft_dir: String,
    pub max_concurrent_downloads: usize,
    // Game defaults
    pub default_java_path: String,
    pub default_ram_min_mb: u32,
    pub default_ram_max_mb: u32,
    pub default_resolution_width: u32,
    pub default_resolution_height: u32,
    pub default_fullscreen: bool,
    pub default_jvm_args: String,
    // Appearance
    pub glass_intensity: u32, // 0..100
    pub background_effects: bool,
    pub accent_color: String, // "cyan" | "blue" | "violet"
    pub sidebar_collapsed: bool,
    pub animation_intensity: String, // "full" | "subtle" | "off"
    pub reduce_motion: bool,
    // Integrations
    pub update_manifest_url: String,
    #[serde(default = "default_true")]
    pub discord_rpc_enabled: bool,
    #[serde(default)]
    pub discord_rpc_app_id: String,
    #[serde(default = "default_true")]
    pub discord_rpc_show_profile: bool,
    #[serde(default = "default_true")]
    pub discord_rpc_show_idle: bool,
    #[serde(default = "default_discord_asset")]
    pub discord_rpc_large_image_key: String,
}

fn default_true() -> bool {
    true
}

fn default_discord_asset() -> String {
    "jabaz_logo".into()
}

impl LauncherSettings {
    pub fn defaults(paths: &LauncherPaths) -> Self {
        Self {
            theme: "dark-glass".into(),
            language: "en".into(),
            startup_behavior: "dashboard".into(),
            auto_check_updates: true,
            release_channel: "stable".into(),
            notifications_enabled: true,
            download_dir: paths.downloads.to_string_lossy().to_string(),
            minecraft_dir: paths.minecraft.to_string_lossy().to_string(),
            max_concurrent_downloads: 6,
            default_java_path: String::new(),
            default_ram_min_mb: 2048,
            default_ram_max_mb: 4096,
            default_resolution_width: 1280,
            default_resolution_height: 720,
            default_fullscreen: false,
            default_jvm_args: String::new(),
            glass_intensity: 75,
            background_effects: true,
            accent_color: "cyan".into(),
            sidebar_collapsed: false,
            animation_intensity: "full".into(),
            reduce_motion: false,
            update_manifest_url: String::new(),
            discord_rpc_enabled: true,
            discord_rpc_app_id: crate::modules::discord_rpc::DiscordRpcManager::default_app_id(),
            discord_rpc_show_profile: true,
            discord_rpc_show_idle: true,
            discord_rpc_large_image_key: "jabaz_logo".into(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StorageSummary {
    pub cache_bytes: u64,
    pub downloads_bytes: u64,
    pub backups_bytes: u64,
    pub instances_bytes: u64,
    pub total_bytes: u64,
    pub root_dir: String,
}

#[derive(Clone)]
pub struct SettingsManager {
    db: Database,
    paths: LauncherPaths,
}

impl SettingsManager {
    pub fn new(db: Database, paths: LauncherPaths) -> Self {
        Self { db, paths }
    }

    pub fn load(&self) -> Result<LauncherSettings> {
        let mut settings = LauncherSettings::defaults(&self.paths);
        let saved: Option<String> = self.db.with_conn(|conn| {
            let res = conn.query_row(
                "SELECT value FROM settings WHERE key = 'launcher_settings'",
                [],
                |r| r.get(0),
            );
            match res {
                Ok(v) => Ok(Some(v)),
                Err(rusqlite::Error::QueryReturnedNoRows) => Ok(None),
                Err(e) => Err(e.into()),
            }
        })?;
        if let Some(raw) = saved {
            if let Ok(parsed) = serde_json::from_str::<LauncherSettings>(&raw) {
                settings = parsed;
            }
        }
        Ok(settings)
    }

    pub fn save(&self, settings: &LauncherSettings) -> Result<LauncherSettings> {
        let json = serde_json::to_string(settings)?;
        let now = Utc::now().to_rfc3339();
        self.db.with_conn(|conn| {
            conn.execute(
                "INSERT INTO settings (key, value, updated_at) VALUES ('launcher_settings', ?1, ?2)
                 ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
                params![json, now],
            )?;
            Ok(())
        })?;
        Ok(settings.clone())
    }

    pub fn reset(&self) -> Result<LauncherSettings> {
        let defaults = LauncherSettings::defaults(&self.paths);
        self.save(&defaults)
    }

    pub fn storage_summary(&self) -> StorageSummary {
        let cache_bytes = dir_size_bytes(&self.paths.cache);
        let downloads_bytes = dir_size_bytes(&self.paths.downloads);
        let backups_bytes = dir_size_bytes(&self.paths.backups);
        let instances_bytes = dir_size_bytes(&self.paths.instances);
        let total_bytes = dir_size_bytes(&self.paths.root);
        StorageSummary {
            cache_bytes,
            downloads_bytes,
            backups_bytes,
            instances_bytes,
            total_bytes,
            root_dir: self.paths.root.to_string_lossy().to_string(),
        }
    }

    pub fn clear_cache(&self) -> Result<u64> {
        let freed = dir_size_bytes(&self.paths.cache);
        if self.paths.cache.exists() {
            let _ = fs::remove_dir_all(&self.paths.cache);
            fs::create_dir_all(&self.paths.cache)?;
        }
        Ok(freed)
    }

    pub fn backup_database(&self) -> Result<String> {
        let p = self.db.backup_to(&self.paths.backups)?;
        Ok(p.to_string_lossy().to_string())
    }
}
