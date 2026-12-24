use crate::error::{LauncherError, Result};
use crate::modules::database::Database;
use crate::modules::launcher_core::{sanitize_filename, LauncherPaths};
use base64::{engine::general_purpose::STANDARD as B64, Engine};
use chrono::Utc;
use rusqlite::params;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::Path;
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CosmeticItem {
    pub id: String,
    pub account_uuid: Option<String>,
    pub name: String,
    pub category: String, // "cape" | "wing" | "aura"
    pub asset_path: Option<String>,
    pub preview_key: Option<String>,
    pub preview_data_url: Option<String>,
    pub equipped: bool,
    pub requires_mod_sync: bool,
    pub visibility_notice: String,
    pub created_at: String,
}

#[derive(Clone)]
pub struct CosmeticManager {
    db: Database,
    paths: LauncherPaths,
}

impl CosmeticManager {
    pub fn new(db: Database, paths: LauncherPaths) -> Self {
        Self { db, paths }
    }

    pub fn list_cosmetics(&self) -> Result<Vec<CosmeticItem>> {
        let mut items = self.db.with_conn(|conn| {
            let mut stmt = conn.prepare(
                "SELECT id, account_uuid, name, category, asset_path, preview_key,
                        equipped, requires_mod_sync, created_at
                 FROM cosmetics ORDER BY equipped DESC, created_at DESC",
            )?;
            let rows = stmt
                .query_map([], |r| {
                    let asset_path: Option<String> = r.get(4)?;
                    let preview_data_url = asset_path.as_deref().and_then(read_image_data_url);
                    let requires_mod_sync = r.get::<_, i64>(7)? != 0;
                    Ok(CosmeticItem {
                        id: r.get(0)?,
                        account_uuid: r.get(1)?,
                        name: r.get(2)?,
                        category: r.get(3)?,
                        asset_path,
                        preview_key: r.get(5)?,
                        preview_data_url,
                        equipped: r.get::<_, i64>(6)? != 0,
                        requires_mod_sync,
                        visibility_notice: if requires_mod_sync {
                            "Local preview only. Other multiplayer players can only see custom capes when both sides use a supported cosmetic sync mod or official Mojang cape.".into()
                        } else {
                            "Official Mojang cosmetic synced via Minecraft Services.".into()
                        },
                        created_at: r.get(8)?,
                    })
                })?
                .collect::<std::result::Result<Vec<_>, _>>()?;
            Ok(rows)
        })?;

        if items.is_empty() {
            let built_in = self.register_builtin_cape()?;
            items.push(built_in);
        }
        Ok(items)
    }

    fn register_builtin_cape(&self) -> Result<CosmeticItem> {
        let id = Uuid::new_v4().to_string();
        let now = Utc::now().to_rfc3339();
        self.db.with_conn(|conn| {
            conn.execute(
                "INSERT INTO cosmetics (id, account_uuid, name, category, asset_path, preview_key,
                 equipped, requires_mod_sync, metadata_json, created_at)
                 VALUES (?1, NULL, 'JABAZ Obsidian Prism Cape', 'cape', NULL, 'obsidian_prism',
                 1, 1, '{}', ?2)",
                params![id, now],
            )?;
            Ok(())
        })?;
        Ok(CosmeticItem {
            id,
            account_uuid: None,
            name: "JABAZ Obsidian Prism Cape".into(),
            category: "cape".into(),
            asset_path: None,
            preview_key: Some("obsidian_prism".into()),
            preview_data_url: None,
            equipped: true,
            requires_mod_sync: true,
            visibility_notice: "Local preview only. Other multiplayer players can only see custom capes when both sides use a supported cosmetic sync mod or official Mojang cape.".into(),
            created_at: now,
        })
    }

    pub fn import_custom_cape(
        &self,
        name: &str,
        source_png: &Path,
        account_uuid: Option<String>,
    ) -> Result<CosmeticItem> {
        let ext = source_png
            .extension()
            .and_then(|s| s.to_str())
            .unwrap_or_default()
            .to_ascii_lowercase();
        if ext != "png" && ext != "webp" {
            return Err(LauncherError::Validation(
                "Cape texture must be a PNG or WebP image file.".into(),
            ));
        }
        let meta = fs::metadata(source_png)?;
        if meta.len() > 5 * 1024 * 1024 {
            return Err(LauncherError::Validation(
                "Cape image must be smaller than 5 MB.".into(),
            ));
        }

        let safe_name = sanitize_filename(
            source_png
                .file_name()
                .and_then(|s| s.to_str())
                .unwrap_or("custom_cape.png"),
        )?;
        let id = Uuid::new_v4().to_string();
        let dest = self
            .paths
            .cosmetics
            .join(format!("{}_{safe_name}", &id[..8]));
        fs::create_dir_all(&self.paths.cosmetics)?;
        fs::copy(source_png, &dest)?;

        let now = Utc::now().to_rfc3339();
        let asset_path_str = dest.to_string_lossy().to_string();
        self.db.with_conn(|conn| {
            conn.execute(
                "INSERT INTO cosmetics (id, account_uuid, name, category, asset_path, preview_key,
                 equipped, requires_mod_sync, metadata_json, created_at)
                 VALUES (?1, ?2, ?3, 'cape', ?4, NULL, 0, 1, '{}', ?5)",
                params![id, account_uuid, name.trim(), asset_path_str, now],
            )?;
            Ok(())
        })?;

        Ok(CosmeticItem {
            id,
            account_uuid,
            name: name.trim().to_string(),
            category: "cape".into(),
            asset_path: Some(asset_path_str.clone()),
            preview_key: None,
            preview_data_url: read_image_data_url(&asset_path_str),
            equipped: false,
            requires_mod_sync: true,
            visibility_notice: "Local preview only. Other multiplayer players can only see custom capes when both sides use a supported cosmetic sync mod or official Mojang cape.".into(),
            created_at: now,
        })
    }

    pub fn equip_cosmetic(&self, cosmetic_id: &str) -> Result<()> {
        let category: String = self.db.with_conn(|conn| {
            conn.query_row(
                "SELECT category FROM cosmetics WHERE id = ?1",
                params![cosmetic_id],
                |r| r.get(0),
            )
            .map_err(|_| LauncherError::NotFound("Cosmetic item not found".into()))
        })?;
        self.db.with_conn_mut(|conn| {
            let tx = conn.transaction()?;
            tx.execute(
                "UPDATE cosmetics SET equipped = 0 WHERE category = ?1",
                params![category],
            )?;
            tx.execute(
                "UPDATE cosmetics SET equipped = 1 WHERE id = ?1",
                params![cosmetic_id],
            )?;
            tx.commit()?;
            Ok(())
        })
    }

    pub fn remove_cosmetic(&self, cosmetic_id: &str) -> Result<()> {
        let asset_path: Option<String> = self.db.with_conn(|conn| {
            conn.query_row(
                "SELECT asset_path FROM cosmetics WHERE id = ?1",
                params![cosmetic_id],
                |r| r.get(0),
            )
            .map_err(|_| LauncherError::NotFound("Cosmetic item not found".into()))
        })?;
        if let Some(p) = asset_path {
            let _ = fs::remove_file(p);
        }
        self.db.with_conn(|conn| {
            conn.execute("DELETE FROM cosmetics WHERE id = ?1", params![cosmetic_id])?;
            Ok(())
        })
    }
}

fn read_image_data_url(path: &str) -> Option<String> {
    let p = Path::new(path);
    if !p.exists() {
        return None;
    }
    let bytes = fs::read(p).ok()?;
    let mime = match p.extension().and_then(|s| s.to_str()).unwrap_or("png") {
        "webp" => "image/webp",
        "jpg" | "jpeg" => "image/jpeg",
        _ => "image/png",
    };
    Some(format!("data:{mime};base64,{}", B64.encode(bytes)))
}
