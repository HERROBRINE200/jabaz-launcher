use crate::error::{LauncherError, Result};
use crate::modules::database::Database;
use crate::modules::launcher_core::sanitize_filename;
use crate::modules::profile_manager::ProfileManager;
use base64::{engine::general_purpose::STANDARD as B64, Engine};
use chrono::Utc;
use rusqlite::params;
use serde::{Deserialize, Serialize};
use std::fs::{self, File};
use std::io::Read;
use std::path::{Path, PathBuf};
use uuid::Uuid;
use zip::ZipArchive;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ResourcePackItem {
    pub id: String,
    pub profile_id: String,
    pub name: String,
    pub file_name: String,
    pub pack_format: Option<i32>,
    pub supported_versions: String,
    pub description: String,
    pub preview_data_url: Option<String>,
    pub enabled: bool,
    pub compatible: bool,
    pub installed_at: String,
}

#[derive(Clone)]
pub struct ResourcePackManager {
    db: Database,
    profiles: ProfileManager,
}

impl ResourcePackManager {
    pub fn new(db: Database, profiles: ProfileManager) -> Self {
        Self { db, profiles }
    }

    pub fn list_packs(&self, profile_id: &str) -> Result<Vec<ResourcePackItem>> {
        let profile = self.profiles.get_profile(profile_id)?;
        let dir = PathBuf::from(&profile.game_dir).join("resourcepacks");
        let rows = self.db.with_conn(|conn| {
            let mut stmt = conn.prepare(
                "SELECT id, profile_id, name, file_name, pack_format, description, enabled, compatible, installed_at
                 FROM resource_packs WHERE profile_id = ?1 ORDER BY name ASC",
            )?;
            let items = stmt
                .query_map(params![profile_id], |r| {
                    let file_name: String = r.get(3)?;
                    let pack_format: Option<i32> = r.get(4)?;
                    let full_path = dir.join(&file_name);
                    let preview_data_url = extract_pack_png(&full_path);
                    Ok(ResourcePackItem {
                        id: r.get(0)?,
                        profile_id: r.get(1)?,
                        name: r.get(2)?,
                        file_name,
                        pack_format,
                        supported_versions: pack_format_to_range(pack_format),
                        description: r.get(5)?,
                        preview_data_url,
                        enabled: r.get::<_, i64>(6)? != 0,
                        compatible: r.get::<_, i64>(7)? != 0,
                        installed_at: r.get(8)?,
                    })
                })?
                .collect::<std::result::Result<Vec<_>, _>>()?;
            Ok(items)
        })?;
        Ok(rows)
    }

    pub fn import_pack(&self, profile_id: &str, source_zip: &Path) -> Result<ResourcePackItem> {
        let profile = self.profiles.get_profile(profile_id)?;
        let dir = PathBuf::from(&profile.game_dir).join("resourcepacks");
        fs::create_dir_all(&dir)?;

        let file_name = sanitize_filename(
            source_zip
                .file_name()
                .and_then(|s| s.to_str())
                .ok_or_else(|| LauncherError::Validation("Invalid resource pack file".into()))?,
        )?;
        let dest = dir.join(&file_name);
        if dest.exists() {
            return Err(LauncherError::Validation(format!(
                "Resource pack '{file_name}' already exists in this profile."
            )));
        }
        fs::copy(source_zip, &dest)?;

        let (pack_format, description) = read_pack_mcmeta(&dest);
        let compatible = check_pack_format_compatibility(pack_format, &profile.minecraft_version);
        let display_name = file_name
            .trim_end_matches(".zip")
            .trim_end_matches(".disabled")
            .replace(['_', '-'], " ");
        let now = Utc::now().to_rfc3339();
        let id = Uuid::new_v4().to_string();

        self.db.with_conn(|conn| {
            conn.execute(
                "INSERT INTO resource_packs (id, profile_id, name, file_name, pack_format, description,
                 enabled, compatible, installed_at) VALUES (?1,?2,?3,?4,?5,?6,1,?7,?8)",
                params![
                    id,
                    profile_id,
                    display_name,
                    file_name,
                    pack_format,
                    description,
                    if compatible { 1 } else { 0 },
                    now
                ],
            )?;
            Ok(())
        })?;

        Ok(ResourcePackItem {
            id,
            profile_id: profile_id.to_string(),
            name: display_name,
            file_name,
            pack_format,
            supported_versions: pack_format_to_range(pack_format),
            description,
            preview_data_url: extract_pack_png(&dest),
            enabled: true,
            compatible,
            installed_at: now,
        })
    }

    pub fn toggle_pack(&self, pack_id: &str, enabled: bool) -> Result<()> {
        let (profile_id, file_name): (String, String) = self.db.with_conn(|conn| {
            conn.query_row(
                "SELECT profile_id, file_name FROM resource_packs WHERE id = ?1",
                params![pack_id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .map_err(|_| LauncherError::NotFound("Resource pack not found".into()))
        })?;
        let profile = self.profiles.get_profile(&profile_id)?;
        let dir = PathBuf::from(&profile.game_dir).join("resourcepacks");
        let new_name = if enabled {
            file_name
                .strip_suffix(".disabled")
                .unwrap_or(&file_name)
                .to_string()
        } else if file_name.ends_with(".disabled") {
            file_name.clone()
        } else {
            format!("{file_name}.disabled")
        };
        let src = dir.join(&file_name);
        let dst = dir.join(&new_name);
        if src.exists() && src != dst {
            fs::rename(src, dst)?;
        }
        self.db.with_conn(|conn| {
            conn.execute(
                "UPDATE resource_packs SET enabled = ?1, file_name = ?2 WHERE id = ?3",
                params![if enabled { 1 } else { 0 }, new_name, pack_id],
            )?;
            Ok(())
        })
    }

    pub fn remove_pack(&self, pack_id: &str) -> Result<()> {
        let (profile_id, file_name): (String, String) = self.db.with_conn(|conn| {
            conn.query_row(
                "SELECT profile_id, file_name FROM resource_packs WHERE id = ?1",
                params![pack_id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .map_err(|_| LauncherError::NotFound("Resource pack not found".into()))
        })?;
        let profile = self.profiles.get_profile(&profile_id)?;
        let path = PathBuf::from(&profile.game_dir)
            .join("resourcepacks")
            .join(&file_name);
        if path.exists() {
            fs::remove_file(path)?;
        }
        self.db.with_conn(|conn| {
            conn.execute("DELETE FROM resource_packs WHERE id = ?1", params![pack_id])?;
            Ok(())
        })
    }
}

fn read_pack_mcmeta(zip_path: &Path) -> (Option<i32>, String) {
    let Ok(file) = File::open(zip_path) else {
        return (None, String::new());
    };
    let Ok(mut zip) = ZipArchive::new(file) else {
        return (None, String::new());
    };
    let Ok(mut entry) = zip.by_name("pack.mcmeta") else {
        return (None, String::new());
    };
    let mut raw = String::new();
    if entry.read_to_string(&mut raw).is_err() {
        return (None, String::new());
    }
    let Ok(val) = serde_json::from_str::<serde_json::Value>(&raw) else {
        return (None, String::new());
    };
    let fmt = val["pack"]["pack_format"].as_i64().map(|v| v as i32);
    let desc = val["pack"]["description"]
        .as_str()
        .unwrap_or_default()
        .to_string();
    (fmt, desc)
}

fn extract_pack_png(zip_path: &Path) -> Option<String> {
    let file = File::open(zip_path).ok()?;
    let mut zip = ZipArchive::new(file).ok()?;
    let mut entry = zip.by_name("pack.png").ok()?;
    if entry.size() > 2 * 1024 * 1024 {
        return None;
    }
    let mut bytes = Vec::new();
    entry.read_to_end(&mut bytes).ok()?;
    Some(format!("data:image/png;base64,{}", B64.encode(bytes)))
}

pub fn pack_format_to_range(fmt: Option<i32>) -> String {
    match fmt {
        Some(1) => "1.6.1 – 1.8.9".into(),
        Some(2) => "1.9 – 1.10.2".into(),
        Some(3) => "1.11 – 1.12.2".into(),
        Some(4) => "1.13 – 1.14.4".into(),
        Some(5) => "1.15 – 1.16.1".into(),
        Some(6) => "1.16.2 – 1.16.5".into(),
        Some(7) => "1.17 – 1.17.1".into(),
        Some(8) => "1.18 – 1.18.2".into(),
        Some(9) => "1.19 – 1.19.2".into(),
        Some(12) => "1.19.3".into(),
        Some(13) => "1.19.4".into(),
        Some(15) => "1.20 – 1.20.1".into(),
        Some(18) => "1.20.2".into(),
        Some(22) => "1.20.3 – 1.20.4".into(),
        Some(32) => "1.20.5 – 1.20.6".into(),
        Some(34) => "1.21 – 1.21.1".into(),
        Some(42) => "1.21.2 – 1.21.3".into(),
        Some(46) => "1.21.4".into(),
        Some(55) => "1.21.5+".into(),
        Some(n) => format!("Format {n}"),
        None => "Unknown".into(),
    }
}

fn check_pack_format_compatibility(fmt: Option<i32>, mc_version: &str) -> bool {
    let Some(f) = fmt else {
        return true;
    };
    if mc_version.starts_with("1.21.4") {
        (34..=48).contains(&f)
    } else if mc_version.starts_with("1.21") {
        (32..=55).contains(&f)
    } else if mc_version.starts_with("1.20") {
        (15..=32).contains(&f)
    } else {
        true
    }
}
