use crate::error::{LauncherError, Result};
use crate::modules::database::Database;
use crate::modules::launcher_core::{sanitize_filename, LauncherPaths};
use base64::{engine::general_purpose::STANDARD as B64, Engine};
use chrono::Utc;
use flate2::{write::ZlibEncoder, Compression};
use rusqlite::params;
use serde::{Deserialize, Serialize};
use std::fs::{self, File};
use std::io::Write;
use std::path::Path;
use uuid::Uuid;
use zip::write::SimpleFileOptions;
use zip::ZipWriter;

const DEFAULT_MC_SKIN_NAMES: &[&str] = &[
    "steve", "alex", "ari", "efe", "kai", "makena", "noor", "sunny", "zuri",
];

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

#[derive(Debug, Clone, Serialize, Deserialize)]
struct ActiveSkinMeta {
    variant: String, // "classic" | "slim"
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct CapeToggleMeta {
    enabled: bool,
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
                            "Applied locally via JABAZ Client Cosmetics Resource Pack (Singleplayer, LAN & mod-compatible servers). Official Mojang capes require a Microsoft account.".into()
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
            visibility_notice: "Applied locally via JABAZ Client Cosmetics Resource Pack (Singleplayer, LAN & mod-compatible servers).".into(),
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
        self.db.with_conn_mut(|conn| {
            let tx = conn.transaction()?;
            tx.execute(
                "UPDATE cosmetics SET equipped = 0 WHERE category = 'cape'",
                [],
            )?;
            tx.execute(
                "INSERT INTO cosmetics (id, account_uuid, name, category, asset_path, preview_key,
                 equipped, requires_mod_sync, metadata_json, created_at)
                 VALUES (?1, ?2, ?3, 'cape', ?4, NULL, 1, 1, '{}', ?5)",
                params![id, account_uuid, name.trim(), asset_path_str, now],
            )?;
            tx.commit()?;
            Ok(())
        })?;
        let _ = self.set_cape_enabled(true);

        Ok(CosmeticItem {
            id,
            account_uuid,
            name: name.trim().to_string(),
            category: "cape".into(),
            asset_path: Some(asset_path_str.clone()),
            preview_key: None,
            preview_data_url: read_image_data_url(&asset_path_str),
            equipped: true,
            requires_mod_sync: true,
            visibility_notice: "Applied locally via JABAZ Client Cosmetics Resource Pack (Singleplayer, LAN & mod-compatible servers).".into(),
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
        })?;
        if category == "cape" {
            self.set_cape_enabled(true)?;
        }
        Ok(())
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

    pub fn set_cape_enabled(&self, enabled: bool) -> Result<()> {
        fs::create_dir_all(&self.paths.cosmetics)?;
        let meta = CapeToggleMeta { enabled };
        fs::write(
            self.paths.cosmetics.join("cape_state.json"),
            serde_json::to_string(&meta)?,
        )?;
        Ok(())
    }

    pub fn is_cape_enabled(&self) -> bool {
        let p = self.paths.cosmetics.join("cape_state.json");
        if let Ok(raw) = fs::read_to_string(p) {
            if let Ok(meta) = serde_json::from_str::<CapeToggleMeta>(&raw) {
                return meta.enabled;
            }
        }
        true
    }

    /// Saves the selected/uploaded skin PNG to disk so every game launch injects it cleanly.
    pub fn set_active_skin(&self, png_data_url: &str, variant: &str) -> Result<Vec<u8>> {
        let b64 = png_data_url
            .split_once("base64,")
            .map(|(_, r)| r)
            .unwrap_or(png_data_url)
            .trim();
        let bytes = B64.decode(b64).map_err(|e| {
            LauncherError::Validation(format!("Invalid skin PNG data encoding: {e}"))
        })?;
        if bytes.len() < 8 || &bytes[..8] != b"\x89PNG\r\n\x1a\n" {
            return Err(LauncherError::Validation(
                "Uploaded skin must be a valid PNG image.".into(),
            ));
        }
        if bytes.len() > 2 * 1024 * 1024 {
            return Err(LauncherError::Validation(
                "Skin PNG must be smaller than 2 MB.".into(),
            ));
        }

        fs::create_dir_all(&self.paths.cosmetics)?;
        fs::write(self.paths.cosmetics.join("active_skin.png"), &bytes)?;
        let meta = ActiveSkinMeta {
            variant: if variant.eq_ignore_ascii_case("slim") {
                "slim".into()
            } else {
                "classic".into()
            },
        };
        fs::write(
            self.paths.cosmetics.join("active_skin.json"),
            serde_json::to_string(&meta)?,
        )?;
        Ok(bytes)
    }

    pub fn clear_active_skin(&self) -> Result<()> {
        let _ = fs::remove_file(self.paths.cosmetics.join("active_skin.png"));
        let _ = fs::remove_file(self.paths.cosmetics.join("active_skin.json"));
        Ok(())
    }

    fn load_equipped_cape_png(&self) -> Option<Vec<u8>> {
        if !self.is_cape_enabled() {
            return None;
        }
        let items = self.list_cosmetics().ok()?;
        let equipped = items
            .into_iter()
            .find(|i| i.category == "cape" && i.equipped)?;
        if let Some(ref path) = equipped.asset_path {
            let p = Path::new(path);
            if p.exists() {
                if let Ok(bytes) = fs::read(p) {
                    if bytes.len() >= 8 && &bytes[..8] == b"\x89PNG\r\n\x1a\n" {
                        return Some(bytes);
                    }
                }
            }
        }
        Some(generate_obsidian_prism_cape_png())
    }

    /// Generates `JABAZ_Client_Cosmetics.zip` inside `<game_dir>/resourcepacks/` and activates it
    /// in `<game_dir>/options.txt` so active skin & cape textures apply automatically in-game.
    pub fn sync_cosmetics_resource_pack(&self, game_dir: &Path) -> Result<bool> {
        let skin_path = self.paths.cosmetics.join("active_skin.png");
        let skin_bytes = if skin_path.exists() {
            fs::read(&skin_path).ok()
        } else {
            None
        };
        let cape_bytes = self.load_equipped_cape_png();

        let rp_dir = game_dir.join("resourcepacks");
        let pack_file = rp_dir.join("JABAZ_Client_Cosmetics.zip");

        if skin_bytes.is_none() && cape_bytes.is_none() {
            let _ = fs::remove_file(&pack_file);
            return Ok(false);
        }

        fs::create_dir_all(&rp_dir)?;
        let f = File::create(&pack_file)?;
        let mut zip = ZipWriter::new(f);
        let opts =
            SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);

        let pack_mcmeta = serde_json::json!({
            "pack": {
                "pack_format": 34,
                "supported_formats": { "min_inclusive": 1, "max_inclusive": 999 },
                "min_format": 1,
                "max_format": 999,
                "description": "JABAZ Client Active Skin & Cape Pack"
            }
        });
        zip.start_file("pack.mcmeta", opts)?;
        zip.write_all(serde_json::to_string_pretty(&pack_mcmeta)?.as_bytes())?;

        if let Some(ref skin) = skin_bytes {
            for target in [
                "assets/minecraft/textures/entity/steve.png",
                "assets/minecraft/textures/entity/alex.png",
            ] {
                zip.start_file(target, opts)?;
                zip.write_all(skin)?;
            }
            for model_dir in ["wide", "slim"] {
                for name in DEFAULT_MC_SKIN_NAMES {
                    let entry =
                        format!("assets/minecraft/textures/entity/player/{model_dir}/{name}.png");
                    zip.start_file(entry, opts)?;
                    zip.write_all(skin)?;
                }
            }
        }

        if let Some(ref cape) = cape_bytes {
            for target in [
                "assets/minecraft/textures/entity/cape.png",
                "assets/minecraft/textures/entity/equipment/humanoid/cape.png",
                "assets/minecraft/textures/entity/elytra.png",
                "assets/minecraft/textures/entity/equipment/wings/elytra.png",
            ] {
                zip.start_file(target, opts)?;
                zip.write_all(cape)?;
            }
        }

        zip.finish()?;
        ensure_resource_pack_in_options(game_dir, "file/JABAZ_Client_Cosmetics.zip")?;
        Ok(true)
    }
}

fn ensure_resource_pack_in_options(game_dir: &Path, pack_entry: &str) -> Result<()> {
    let options_path = game_dir.join("options.txt");
    let raw = if options_path.exists() {
        fs::read_to_string(&options_path)?
    } else {
        String::new()
    };

    let mut lines: Vec<String> = raw.lines().map(String::from).collect();
    let mut found = false;
    for line in &mut lines {
        if let Some(rest) = line.strip_prefix("resourcePacks:") {
            found = true;
            let mut list: Vec<String> =
                serde_json::from_str(rest.trim()).unwrap_or_else(|_| vec!["vanilla".into()]);
            if !list.iter().any(|x| x == "vanilla") {
                list.insert(0, "vanilla".into());
            }
            if !list.iter().any(|x| x == pack_entry) {
                list.push(pack_entry.to_string());
            }
            *line = format!(
                "resourcePacks:{}",
                serde_json::to_string(&list).unwrap_or_else(|_| "[\"vanilla\"]".into())
            );
            break;
        }
    }
    if !found {
        let list = vec!["vanilla", pack_entry];
        lines.push(format!("resourcePacks:{}", serde_json::to_string(&list)?));
    }

    let mut out = lines.join("\n");
    if !out.ends_with('\n') {
        out.push('\n');
    }
    fs::write(options_path, out)?;
    Ok(())
}

/// Generates a 64x32 Obsidian & Ember Minecraft cape PNG using pure Rust zlib + CRC32.
pub fn generate_obsidian_prism_cape_png() -> Vec<u8> {
    let w = 64usize;
    let h = 32usize;
    let mut rgba = vec![0u8; w * h * 4];
    for y in 0..h {
        for x in 0..w {
            let idx = (y * w + x) * 4;
            let in_face = (1..=10).contains(&x) && (1..=16).contains(&y);
            let in_back = (12..=21).contains(&x) && (1..=16).contains(&y);
            let is_trim = (x == 1 || x == 10 || y == 1 || y == 16) && in_face
                || (x == 12 || x == 21 || y == 1 || y == 16) && in_back;
            let is_prism = ((5..=6).contains(&x) && (5..=11).contains(&y))
                || ((16..=17).contains(&x) && (5..=11).contains(&y));
            if is_prism {
                rgba[idx] = 249;
                rgba[idx + 1] = 115;
                rgba[idx + 2] = 22;
                rgba[idx + 3] = 255;
            } else if is_trim {
                rgba[idx] = 234;
                rgba[idx + 1] = 88;
                rgba[idx + 2] = 12;
                rgba[idx + 3] = 255;
            } else {
                rgba[idx] = 16;
                rgba[idx + 1] = 18;
                rgba[idx + 2] = 26;
                rgba[idx + 3] = 255;
            }
        }
    }
    encode_png_rgba(w as u32, h as u32, &rgba)
}

fn encode_png_rgba(width: u32, height: u32, rgba: &[u8]) -> Vec<u8> {
    let mut raw_scanlines = Vec::with_capacity((height as usize) * (1 + (width as usize) * 4));
    for row in rgba.chunks_exact((width as usize) * 4) {
        raw_scanlines.push(0); // filter type 0
        raw_scanlines.extend_from_slice(row);
    }
    let mut encoder = ZlibEncoder::new(Vec::new(), Compression::default());
    let _ = encoder.write_all(&raw_scanlines);
    let compressed = encoder.finish().unwrap_or_default();

    let mut out = Vec::new();
    out.extend_from_slice(b"\x89PNG\r\n\x1a\n");
    let mut ihdr = Vec::with_capacity(13);
    ihdr.extend_from_slice(&width.to_be_bytes());
    ihdr.extend_from_slice(&height.to_be_bytes());
    ihdr.extend_from_slice(&[8, 6, 0, 0, 0]); // 8-bit RGBA
    write_png_chunk(&mut out, b"IHDR", &ihdr);
    write_png_chunk(&mut out, b"IDAT", &compressed);
    write_png_chunk(&mut out, b"IEND", &[]);
    out
}

fn write_png_chunk(out: &mut Vec<u8>, tag: &[u8; 4], data: &[u8]) {
    out.extend_from_slice(&(data.len() as u32).to_be_bytes());
    out.extend_from_slice(tag);
    out.extend_from_slice(data);
    let crc = crc32_ieee(tag, data);
    out.extend_from_slice(&crc.to_be_bytes());
}

fn crc32_ieee(tag: &[u8; 4], data: &[u8]) -> u32 {
    let mut crc: u32 = 0xffff_ffff;
    for &b in tag.iter().chain(data.iter()) {
        crc ^= b as u32;
        for _ in 0..8 {
            let mask = (crc & 1).wrapping_neg();
            crc = (crc >> 1) ^ (0xedb8_8320 & mask);
        }
    }
    !crc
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

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn builds_cosmetics_pack_and_enables_in_options_txt() {
        let dir = tempdir().unwrap();
        let paths = LauncherPaths::from_root(dir.path().to_path_buf()).unwrap();
        let db = Database::in_memory().unwrap();
        let mgr = CosmeticManager::new(db, paths);
        let cape_png = generate_obsidian_prism_cape_png();
        assert_eq!(&cape_png[..8], b"\x89PNG\r\n\x1a\n");

        let b64 = format!("data:image/png;base64,{}", B64.encode(&cape_png));
        mgr.set_active_skin(&b64, "classic").unwrap();
        let game_dir = dir.path().join("instance");
        fs::create_dir_all(&game_dir).unwrap();
        assert!(mgr.sync_cosmetics_resource_pack(&game_dir).unwrap());
        assert!(game_dir
            .join("resourcepacks")
            .join("JABAZ_Client_Cosmetics.zip")
            .exists());
        let opts = fs::read_to_string(game_dir.join("options.txt")).unwrap();
        assert!(opts.contains("file/JABAZ_Client_Cosmetics.zip"));
    }
}
