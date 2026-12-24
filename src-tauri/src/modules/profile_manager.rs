use crate::error::{LauncherError, Result};
use crate::modules::database::Database;
use crate::modules::launcher_core::{ensure_under_root, sanitize_identifier, LauncherPaths};
use chrono::Utc;
use rusqlite::params;
use serde::{Deserialize, Serialize};
use std::fs::{self, File};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use uuid::Uuid;
use walkdir::WalkDir;
use zip::write::SimpleFileOptions;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Profile {
    pub id: String,
    pub name: String,
    pub icon: String,
    pub minecraft_version: String,
    pub loader: String,
    pub loader_version: Option<String>,
    pub java_path: Option<String>,
    pub ram_min_mb: u32,
    pub ram_max_mb: u32,
    pub resolution_width: u32,
    pub resolution_height: u32,
    pub fullscreen: bool,
    pub jvm_args: String,
    pub game_dir: String,
    pub is_default: bool,
    pub performance_preset: String,
    pub notes: String,
    pub last_played_at: Option<String>,
    pub play_time_seconds: u64,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CreateProfileInput {
    pub name: String,
    pub icon: Option<String>,
    pub minecraft_version: String,
    pub loader: String,
    pub loader_version: Option<String>,
    pub java_path: Option<String>,
    pub ram_min_mb: Option<u32>,
    pub ram_max_mb: Option<u32>,
    pub resolution_width: Option<u32>,
    pub resolution_height: Option<u32>,
    pub fullscreen: Option<bool>,
    pub jvm_args: Option<String>,
    pub performance_preset: Option<String>,
    pub notes: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UpdateProfileInput {
    pub name: Option<String>,
    pub icon: Option<String>,
    pub minecraft_version: Option<String>,
    pub loader: Option<String>,
    pub loader_version: Option<String>,
    pub java_path: Option<String>,
    pub ram_min_mb: Option<u32>,
    pub ram_max_mb: Option<u32>,
    pub resolution_width: Option<u32>,
    pub resolution_height: Option<u32>,
    pub fullscreen: Option<bool>,
    pub jvm_args: Option<String>,
    pub performance_preset: Option<String>,
    pub notes: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct ProfileExportManifest {
    format_version: u32,
    exported_at: String,
    profile: Profile,
}

#[derive(Clone)]
pub struct ProfileManager {
    db: Database,
    paths: LauncherPaths,
}

impl ProfileManager {
    pub fn new(db: Database, paths: LauncherPaths) -> Self {
        Self { db, paths }
    }

    pub fn list_profiles(&self) -> Result<Vec<Profile>> {
        self.db.with_conn(|conn| {
            let mut stmt = conn.prepare(
                "SELECT id, name, icon, minecraft_version, loader, loader_version, java_path,
                        ram_min_mb, ram_max_mb, resolution_width, resolution_height, fullscreen,
                        jvm_args, game_dir, is_default, performance_preset, notes, last_played_at,
                        play_time_seconds, created_at, updated_at
                 FROM profiles ORDER BY is_default DESC, COALESCE(last_played_at, updated_at) DESC",
            )?;
            let rows = stmt
                .query_map([], map_profile_row)?
                .collect::<std::result::Result<Vec<_>, _>>()?;
            Ok(rows)
        })
    }

    pub fn get_profile(&self, id: &str) -> Result<Profile> {
        self.db.with_conn(|conn| {
            conn.query_row(
                "SELECT id, name, icon, minecraft_version, loader, loader_version, java_path,
                        ram_min_mb, ram_max_mb, resolution_width, resolution_height, fullscreen,
                        jvm_args, game_dir, is_default, performance_preset, notes, last_played_at,
                        play_time_seconds, created_at, updated_at
                 FROM profiles WHERE id = ?1",
                params![id],
                map_profile_row,
            )
            .map_err(|_| LauncherError::NotFound(format!("Profile '{id}' not found")))
        })
    }

    pub fn create_profile(&self, input: CreateProfileInput) -> Result<Profile> {
        let name = input.name.trim();
        if name.is_empty() {
            return Err(LauncherError::Validation(
                "Profile name cannot be empty".into(),
            ));
        }
        let id = Uuid::new_v4().to_string();
        let game_dir = self.paths.instance_dir(&id)?;
        fs::create_dir_all(&game_dir)?;
        for sub in [
            "mods",
            "config",
            "resourcepacks",
            "shaderpacks",
            "screenshots",
            "replay_recordings",
        ] {
            let _ = fs::create_dir_all(game_dir.join(sub));
        }

        let is_first = self.list_profiles()?.is_empty();
        let now = Utc::now().to_rfc3339();
        let ram_min = input.ram_min_mb.unwrap_or(2048).clamp(512, 32768);
        let ram_max = input
            .ram_max_mb
            .unwrap_or(4096)
            .max(ram_min)
            .clamp(512, 65536);

        let profile = Profile {
            id: id.clone(),
            name: name.to_string(),
            icon: input.icon.unwrap_or_else(|| "cube".into()),
            minecraft_version: input.minecraft_version.trim().to_string(),
            loader: input.loader.to_ascii_lowercase(),
            loader_version: input.loader_version.filter(|s| !s.trim().is_empty()),
            java_path: input.java_path.filter(|s| !s.trim().is_empty()),
            ram_min_mb: ram_min,
            ram_max_mb: ram_max,
            resolution_width: input.resolution_width.unwrap_or(1280).clamp(640, 7680),
            resolution_height: input.resolution_height.unwrap_or(720).clamp(480, 4320),
            fullscreen: input.fullscreen.unwrap_or(false),
            jvm_args: input.jvm_args.unwrap_or_default(),
            game_dir: game_dir.to_string_lossy().to_string(),
            is_default: is_first,
            performance_preset: input
                .performance_preset
                .unwrap_or_else(|| "balanced".into()),
            notes: input.notes.unwrap_or_default(),
            last_played_at: None,
            play_time_seconds: 0,
            created_at: now.clone(),
            updated_at: now,
        };

        self.db.with_conn(|conn| {
            conn.execute(
                "INSERT INTO profiles (id, name, icon, minecraft_version, loader, loader_version,
                 java_path, ram_min_mb, ram_max_mb, resolution_width, resolution_height, fullscreen,
                 jvm_args, game_dir, is_default, performance_preset, notes, last_played_at,
                 play_time_seconds, created_at, updated_at)
                 VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18,?19,?20,?21)",
                params![
                    profile.id,
                    profile.name,
                    profile.icon,
                    profile.minecraft_version,
                    profile.loader,
                    profile.loader_version,
                    profile.java_path,
                    profile.ram_min_mb as i64,
                    profile.ram_max_mb as i64,
                    profile.resolution_width as i64,
                    profile.resolution_height as i64,
                    if profile.fullscreen { 1 } else { 0 },
                    profile.jvm_args,
                    profile.game_dir,
                    if profile.is_default { 1 } else { 0 },
                    profile.performance_preset,
                    profile.notes,
                    profile.last_played_at,
                    profile.play_time_seconds as i64,
                    profile.created_at,
                    profile.updated_at,
                ],
            )?;
            Ok(())
        })?;
        Ok(profile)
    }

    pub fn update_profile(&self, id: &str, patch: UpdateProfileInput) -> Result<Profile> {
        let mut prof = self.get_profile(id)?;
        if let Some(name) = patch.name {
            let t = name.trim();
            if t.is_empty() {
                return Err(LauncherError::Validation(
                    "Profile name cannot be empty".into(),
                ));
            }
            prof.name = t.to_string();
        }
        if let Some(icon) = patch.icon {
            prof.icon = icon;
        }
        if let Some(mc) = patch.minecraft_version {
            prof.minecraft_version = mc;
        }
        if let Some(loader) = patch.loader {
            prof.loader = loader.to_ascii_lowercase();
        }
        if let Some(lv) = patch.loader_version {
            prof.loader_version = if lv.trim().is_empty() { None } else { Some(lv) };
        }
        if let Some(jp) = patch.java_path {
            prof.java_path = if jp.trim().is_empty() { None } else { Some(jp) };
        }
        if let Some(min) = patch.ram_min_mb {
            prof.ram_min_mb = min.clamp(512, 32768);
        }
        if let Some(max) = patch.ram_max_mb {
            prof.ram_max_mb = max.max(prof.ram_min_mb).clamp(512, 65536);
        }
        if let Some(w) = patch.resolution_width {
            prof.resolution_width = w.clamp(640, 7680);
        }
        if let Some(h) = patch.resolution_height {
            prof.resolution_height = h.clamp(480, 4320);
        }
        if let Some(fs_flag) = patch.fullscreen {
            prof.fullscreen = fs_flag;
        }
        if let Some(args) = patch.jvm_args {
            prof.jvm_args = args;
        }
        if let Some(preset) = patch.performance_preset {
            prof.performance_preset = preset;
        }
        if let Some(notes) = patch.notes {
            prof.notes = notes;
        }
        prof.updated_at = Utc::now().to_rfc3339();

        self.db.with_conn(|conn| {
            conn.execute(
                "UPDATE profiles SET name=?1, icon=?2, minecraft_version=?3, loader=?4,
                 loader_version=?5, java_path=?6, ram_min_mb=?7, ram_max_mb=?8,
                 resolution_width=?9, resolution_height=?10, fullscreen=?11, jvm_args=?12,
                 performance_preset=?13, notes=?14, updated_at=?15 WHERE id=?16",
                params![
                    prof.name,
                    prof.icon,
                    prof.minecraft_version,
                    prof.loader,
                    prof.loader_version,
                    prof.java_path,
                    prof.ram_min_mb as i64,
                    prof.ram_max_mb as i64,
                    prof.resolution_width as i64,
                    prof.resolution_height as i64,
                    if prof.fullscreen { 1 } else { 0 },
                    prof.jvm_args,
                    prof.performance_preset,
                    prof.notes,
                    prof.updated_at,
                    prof.id,
                ],
            )?;
            Ok(())
        })?;
        Ok(prof)
    }

    pub fn set_default(&self, id: &str) -> Result<()> {
        let _ = self.get_profile(id)?;
        self.db.with_conn_mut(|conn| {
            let tx = conn.transaction()?;
            tx.execute("UPDATE profiles SET is_default = 0", [])?;
            tx.execute(
                "UPDATE profiles SET is_default = 1 WHERE id = ?1",
                params![id],
            )?;
            tx.commit()?;
            Ok(())
        })
    }

    pub fn clone_profile(&self, id: &str, new_name: Option<String>) -> Result<Profile> {
        let src = self.get_profile(id)?;
        let cloned = self.create_profile(CreateProfileInput {
            name: new_name.unwrap_or_else(|| format!("{} (Copy)", src.name)),
            icon: Some(src.icon),
            minecraft_version: src.minecraft_version,
            loader: src.loader,
            loader_version: src.loader_version,
            java_path: src.java_path,
            ram_min_mb: Some(src.ram_min_mb),
            ram_max_mb: Some(src.ram_max_mb),
            resolution_width: Some(src.resolution_width),
            resolution_height: Some(src.resolution_height),
            fullscreen: Some(src.fullscreen),
            jvm_args: Some(src.jvm_args),
            performance_preset: Some(src.performance_preset),
            notes: Some(src.notes),
        })?;

        // Copy lightweight folders (mods, config, resourcepacks, shaderpacks) safely.
        let src_dir = PathBuf::from(&src.game_dir);
        let dst_dir = PathBuf::from(&cloned.game_dir);
        for sub in ["mods", "config", "resourcepacks", "shaderpacks"] {
            let s = src_dir.join(sub);
            if s.exists() {
                copy_dir_recursive(&s, &dst_dir.join(sub))?;
            }
        }
        Ok(cloned)
    }

    /// Creates an automatic zip backup of the profile configuration before deletion.
    pub fn delete_profile(&self, id: &str, delete_files: bool) -> Result<Option<String>> {
        let prof = self.get_profile(id)?;
        let game_dir = PathBuf::from(&prof.game_dir);
        let mut backup_path_str = None;

        if game_dir.exists() {
            let safe_id = sanitize_identifier(id)?;
            let stamp = Utc::now().format("%Y%m%d_%H%M%S");
            let backup_zip = self
                .paths
                .backups
                .join(format!("profile_{safe_id}_{stamp}.zip"));
            let _ = zip_profile_config(&game_dir, &backup_zip);
            if backup_zip.exists() {
                backup_path_str = Some(backup_zip.to_string_lossy().to_string());
            }
        }

        self.db.with_conn(|conn| {
            conn.execute("DELETE FROM profiles WHERE id = ?1", params![id])?;
            Ok(())
        })?;

        if delete_files
            && game_dir.exists()
            && ensure_under_root(&self.paths.instances, &game_dir).is_ok()
        {
            let _ = fs::remove_dir_all(&game_dir);
        }

        // Promote another profile as default if needed.
        let remaining = self.list_profiles()?;
        if !remaining.is_empty() && !remaining.iter().any(|p| p.is_default) {
            let _ = self.set_default(&remaining[0].id);
        }

        Ok(backup_path_str)
    }

    pub fn export_profile_manifest(&self, id: &str, dest_path: &Path) -> Result<PathBuf> {
        let profile = self.get_profile(id)?;
        let manifest = ProfileExportManifest {
            format_version: 1,
            exported_at: Utc::now().to_rfc3339(),
            profile,
        };
        if let Some(parent) = dest_path.parent() {
            fs::create_dir_all(parent)?;
        }
        fs::write(dest_path, serde_json::to_string_pretty(&manifest)?)?;
        Ok(dest_path.to_path_buf())
    }

    pub fn import_profile_manifest(&self, src_path: &Path) -> Result<Profile> {
        let raw = fs::read_to_string(src_path)?;
        let manifest: ProfileExportManifest = serde_json::from_str(&raw)?;
        self.create_profile(CreateProfileInput {
            name: manifest.profile.name,
            icon: Some(manifest.profile.icon),
            minecraft_version: manifest.profile.minecraft_version,
            loader: manifest.profile.loader,
            loader_version: manifest.profile.loader_version,
            java_path: None, // Never trust arbitrary foreign java_path from imported manifest.
            ram_min_mb: Some(manifest.profile.ram_min_mb),
            ram_max_mb: Some(manifest.profile.ram_max_mb),
            resolution_width: Some(manifest.profile.resolution_width),
            resolution_height: Some(manifest.profile.resolution_height),
            fullscreen: Some(manifest.profile.fullscreen),
            jvm_args: Some(manifest.profile.jvm_args),
            performance_preset: Some(manifest.profile.performance_preset),
            notes: Some(manifest.profile.notes),
        })
    }
}

fn map_profile_row(r: &rusqlite::Row<'_>) -> rusqlite::Result<Profile> {
    Ok(Profile {
        id: r.get(0)?,
        name: r.get(1)?,
        icon: r.get(2)?,
        minecraft_version: r.get(3)?,
        loader: r.get(4)?,
        loader_version: r.get(5)?,
        java_path: r.get(6)?,
        ram_min_mb: r.get::<_, i64>(7)?.max(512) as u32,
        ram_max_mb: r.get::<_, i64>(8)?.max(512) as u32,
        resolution_width: r.get::<_, i64>(9)?.max(640) as u32,
        resolution_height: r.get::<_, i64>(10)?.max(480) as u32,
        fullscreen: r.get::<_, i64>(11)? != 0,
        jvm_args: r.get(12)?,
        game_dir: r.get(13)?,
        is_default: r.get::<_, i64>(14)? != 0,
        performance_preset: r.get(15)?,
        notes: r.get(16)?,
        last_played_at: r.get(17)?,
        play_time_seconds: r.get::<_, i64>(18)?.max(0) as u64,
        created_at: r.get(19)?,
        updated_at: r.get(20)?,
    })
}

fn copy_dir_recursive(src: &Path, dst: &Path) -> Result<()> {
    fs::create_dir_all(dst)?;
    for entry in WalkDir::new(src).into_iter().filter_map(|e| e.ok()) {
        let rel = entry.path().strip_prefix(src).unwrap_or(entry.path());
        let target = dst.join(rel);
        if entry.file_type().is_dir() {
            fs::create_dir_all(&target)?;
        } else if entry.file_type().is_file() {
            if let Some(p) = target.parent() {
                fs::create_dir_all(p)?;
            }
            fs::copy(entry.path(), target)?;
        }
    }
    Ok(())
}

fn zip_profile_config(game_dir: &Path, dest_zip: &Path) -> Result<()> {
    if let Some(parent) = dest_zip.parent() {
        fs::create_dir_all(parent)?;
    }
    let file = File::create(dest_zip)?;
    let mut writer = zip::ZipWriter::new(file);
    let opts = SimpleFileOptions::default();
    let mut buf = Vec::new();
    for entry in WalkDir::new(game_dir)
        .max_depth(4)
        .into_iter()
        .filter_map(|e| e.ok())
    {
        if !entry.file_type().is_file() {
            continue;
        }
        let rel = match entry.path().strip_prefix(game_dir) {
            Ok(r) => r,
            Err(_) => continue,
        };
        let rel_str = rel.to_string_lossy().replace('\\', "/");
        if rel_str.starts_with("saves/") || rel_str.starts_with("logs/") {
            continue;
        }
        if entry
            .metadata()
            .map(|m| m.len() > 25 * 1024 * 1024)
            .unwrap_or(true)
        {
            continue;
        }
        writer.start_file(&rel_str, opts)?;
        buf.clear();
        File::open(entry.path())?.read_to_end(&mut buf)?;
        writer.write_all(&buf)?;
    }
    writer.finish()?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn profile_crud_clone_and_backup_delete() {
        let dir = tempdir().unwrap();
        let paths = LauncherPaths::from_root(dir.path().to_path_buf()).unwrap();
        let db = Database::open(&paths.database).unwrap();
        let mgr = ProfileManager::new(db, paths);

        let p = mgr
            .create_profile(CreateProfileInput {
                name: "PvP 1.21".into(),
                icon: Some("swords".into()),
                minecraft_version: "1.21.4".into(),
                loader: "fabric".into(),
                loader_version: Some("0.16.9".into()),
                java_path: None,
                ram_min_mb: Some(2048),
                ram_max_mb: Some(4096),
                resolution_width: Some(1920),
                resolution_height: Some(1080),
                fullscreen: Some(false),
                jvm_args: None,
                performance_preset: Some("high".into()),
                notes: None,
            })
            .unwrap();
        assert!(p.is_default);

        let cloned = mgr.clone_profile(&p.id, None).unwrap();
        assert_ne!(cloned.id, p.id);
        assert_eq!(mgr.list_profiles().unwrap().len(), 2);

        let backup = mgr.delete_profile(&cloned.id, true).unwrap();
        assert!(backup.is_some());
        assert_eq!(mgr.list_profiles().unwrap().len(), 1);
    }
}
