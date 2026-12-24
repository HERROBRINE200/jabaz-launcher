use crate::error::{LauncherError, Result};
use crate::modules::database::Database;
use crate::modules::profile_manager::ProfileManager;
use chrono::Utc;
use rusqlite::params;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;
use uuid::Uuid;

/// Fair-play, server-compliant Fabric client-side HUD & UX configuration for JABAZ Client.
/// Strictly excludes cheats, combat automation, player tracking, or server exploits.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PvpClientConfig {
    pub profile_name: String,
    pub hud_modules: Vec<HudModuleConfig>,
    pub crosshair: CrosshairConfig,
    pub keystrokes: KeystrokesConfig,
    pub animations: AnimationsConfig,
    pub keybinds: Vec<KeybindEntry>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HudModuleConfig {
    pub id: String,
    pub label: String,
    pub enabled: bool,
    pub x: f32,     // Percentage 0..100
    pub y: f32,     // Percentage 0..100
    pub scale: f32, // 0.5..2.0
    pub opacity: f32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CrosshairConfig {
    pub enabled: bool,
    pub shape: String, // "cross" | "dot" | "circle" | "t_shape" | "diamond"
    pub size: f32,
    pub thickness: f32,
    pub gap: f32,
    pub color: String,
    pub outline_enabled: bool,
    pub outline_color: String,
    pub dynamic_movement: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct KeystrokesConfig {
    pub enabled: bool,
    pub show_wasd: bool,
    pub show_mouse_buttons: bool,
    pub show_space: bool,
    pub show_cps: bool,
    pub custom_keys: Vec<String>,
    pub active_color: String,
    pub background_color: String,
    pub x: f32,
    pub y: f32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AnimationsConfig {
    pub smooth_sneak: bool,
    pub item_pickup_pop: bool,
    pub tab_list_fade: bool,
    pub inventory_blur: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct KeybindEntry {
    pub action: String,
    pub key: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PvpPresetRecord {
    pub id: String,
    pub name: String,
    pub is_active: bool,
    pub config: PvpClientConfig,
    pub updated_at: String,
}

impl Default for PvpClientConfig {
    fn default() -> Self {
        Self {
            profile_name: "Default Competitive".into(),
            hud_modules: vec![
                hud_item("fps", "FPS Counter", true, 2.0, 3.0),
                hud_item("cps", "CPS Counter", true, 2.0, 10.0),
                hud_item("ping", "Ping Display", true, 2.0, 17.0),
                hud_item("coords", "Coordinates", true, 2.0, 24.0),
                hud_item("direction", "Direction", true, 46.0, 3.0),
                hud_item("armor", "Armor Status", true, 88.0, 74.0),
                hud_item("potions", "Potion Effects", true, 2.0, 48.0),
                hud_item("keystrokes", "Keystrokes", true, 84.0, 10.0),
                hud_item("clock", "Clock", false, 88.0, 3.0),
                hud_item("stopwatch", "Stopwatch", false, 88.0, 10.0),
                hud_item("memory", "Memory Usage", false, 2.0, 90.0),
            ],
            crosshair: CrosshairConfig {
                enabled: true,
                shape: "cross".into(),
                size: 8.0,
                thickness: 2.0,
                gap: 4.0,
                color: "#22d3ee".into(),
                outline_enabled: true,
                outline_color: "#020617".into(),
                dynamic_movement: true,
            },
            keystrokes: KeystrokesConfig {
                enabled: true,
                show_wasd: true,
                show_mouse_buttons: true,
                show_space: true,
                show_cps: true,
                custom_keys: vec!["SHIFT".into(), "CTRL".into()],
                active_color: "#22d3ee".into(),
                background_color: "#070b16cc".into(),
                x: 84.0,
                y: 10.0,
            },
            animations: AnimationsConfig {
                smooth_sneak: true,
                item_pickup_pop: true,
                tab_list_fade: true,
                inventory_blur: true,
            },
            keybinds: vec![
                KeybindEntry {
                    action: "Open HUD Editor".into(),
                    key: "RSHIFT".into(),
                },
                KeybindEntry {
                    action: "Toggle Sprint Display".into(),
                    key: "I".into(),
                },
                KeybindEntry {
                    action: "Toggle Stopwatch".into(),
                    key: "F9".into(),
                },
                KeybindEntry {
                    action: "Toggle Zoom".into(),
                    key: "C".into(),
                },
            ],
        }
    }
}

fn hud_item(id: &str, label: &str, enabled: bool, x: f32, y: f32) -> HudModuleConfig {
    HudModuleConfig {
        id: id.into(),
        label: label.into(),
        enabled,
        x,
        y,
        scale: 1.0,
        opacity: 0.9,
    }
}

#[derive(Clone)]
pub struct PvpClientManager {
    db: Database,
    profiles: ProfileManager,
}

impl PvpClientManager {
    pub fn new(db: Database, profiles: ProfileManager) -> Self {
        Self { db, profiles }
    }

    pub fn list_presets(&self) -> Result<Vec<PvpPresetRecord>> {
        let existing = self.db.with_conn(|conn| {
            let mut stmt = conn.prepare(
                "SELECT id, name, is_active, config_json, updated_at FROM pvp_configs ORDER BY is_active DESC, name ASC",
            )?;
            let rows = stmt
                .query_map([], |r| {
                    let raw: String = r.get(3)?;
                    let config: PvpClientConfig = serde_json::from_str(&raw).unwrap_or_default();
                    Ok(PvpPresetRecord {
                        id: r.get(0)?,
                        name: r.get(1)?,
                        is_active: r.get::<_, i64>(2)? != 0,
                        config,
                        updated_at: r.get(4)?,
                    })
                })?
                .collect::<std::result::Result<Vec<_>, _>>()?;
            Ok(rows)
        })?;

        if existing.is_empty() {
            let default = self.save_preset(
                None,
                "Default Competitive",
                &PvpClientConfig::default(),
                true,
            )?;
            return Ok(vec![default]);
        }
        Ok(existing)
    }

    pub fn save_preset(
        &self,
        id: Option<String>,
        name: &str,
        config: &PvpClientConfig,
        set_active: bool,
    ) -> Result<PvpPresetRecord> {
        let rec_id = id.unwrap_or_else(|| Uuid::new_v4().to_string());
        let now = Utc::now().to_rfc3339();
        let json = serde_json::to_string(config)?;
        self.db.with_conn_mut(|conn| {
            let tx = conn.transaction()?;
            if set_active {
                tx.execute("UPDATE pvp_configs SET is_active = 0", [])?;
            }
            tx.execute(
                "INSERT INTO pvp_configs (id, name, is_active, config_json, updated_at)
                 VALUES (?1, ?2, ?3, ?4, ?5)
                 ON CONFLICT(id) DO UPDATE SET
                    name = excluded.name,
                    is_active = excluded.is_active,
                    config_json = excluded.config_json,
                    updated_at = excluded.updated_at",
                params![
                    rec_id,
                    name.trim(),
                    if set_active { 1 } else { 0 },
                    json,
                    now
                ],
            )?;
            tx.commit()?;
            Ok(())
        })?;
        Ok(PvpPresetRecord {
            id: rec_id,
            name: name.trim().to_string(),
            is_active: set_active,
            config: config.clone(),
            updated_at: now,
        })
    }

    pub fn delete_preset(&self, id: &str) -> Result<()> {
        self.db.with_conn(|conn| {
            conn.execute("DELETE FROM pvp_configs WHERE id = ?1", params![id])?;
            Ok(())
        })
    }

    /// Writes `config/jabaz-client.json` into the target Fabric profile's isolated game directory.
    pub fn sync_config_to_profile(
        &self,
        profile_id: &str,
        config: &PvpClientConfig,
    ) -> Result<PathBuf> {
        let profile = self.profiles.get_profile(profile_id)?;
        let cfg_dir = PathBuf::from(&profile.game_dir).join("config");
        fs::create_dir_all(&cfg_dir)?;
        let dest = cfg_dir.join("jabaz-client.json");
        fs::write(&dest, serde_json::to_string_pretty(config)?)?;
        Ok(dest)
    }

    pub fn export_json(&self, config: &PvpClientConfig) -> Result<String> {
        Ok(serde_json::to_string_pretty(config)?)
    }

    pub fn import_json(&self, raw: &str) -> Result<PvpClientConfig> {
        serde_json::from_str::<PvpClientConfig>(raw)
            .map_err(|e| LauncherError::Validation(format!("Invalid JABAZ PvP config JSON: {e}")))
    }
}
