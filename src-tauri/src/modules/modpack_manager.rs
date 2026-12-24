use crate::error::{LauncherError, Result};
use crate::modules::database::Database;
use crate::modules::download_engine::{DownloadEngine, DownloadRequest};
use crate::modules::launcher_core::{ensure_under_root, safe_extract_zip_with_options};
use crate::modules::profile_manager::{CreateProfileInput, ProfileManager};
use chrono::Utc;
use rusqlite::params;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs::{self, File};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Emitter};
use uuid::Uuid;
use zip::write::SimpleFileOptions;
use zip::ZipArchive;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ModpackRecord {
    pub id: String,
    pub profile_id: String,
    pub name: String,
    pub author: String,
    pub version: String,
    pub description: String,
    pub source_format: String,
    pub source_project_id: Option<String>,
    pub minecraft_version: String,
    pub loader: String,
    pub loader_version: Option<String>,
    pub missing_deps: Vec<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CreateModpackInput {
    pub name: String,
    pub author: Option<String>,
    pub version: Option<String>,
    pub description: Option<String>,
    pub minecraft_version: String,
    pub loader: String,
    pub loader_version: Option<String>,
}

#[derive(Debug, Deserialize)]
struct MrPackIndex {
    name: String,
    #[serde(rename = "versionId")]
    version_id: Option<String>,
    summary: Option<String>,
    dependencies: HashMap<String, String>,
    files: Vec<MrPackFile>,
}

#[derive(Debug, Deserialize)]
struct MrPackFile {
    path: String,
    hashes: HashMap<String, String>,
    downloads: Vec<String>,
}

#[derive(Debug, Deserialize)]
struct CurseForgeManifest {
    name: String,
    version: Option<String>,
    author: Option<String>,
    minecraft: CfMinecraft,
    files: Vec<CfFileRef>,
}

#[derive(Debug, Deserialize)]
struct CfMinecraft {
    version: String,
    #[serde(rename = "modLoaders")]
    mod_loaders: Vec<CfModLoader>,
}

#[derive(Debug, Deserialize)]
struct CfModLoader {
    id: String,
    primary: Option<bool>,
}

#[derive(Debug, Deserialize)]
struct CfFileRef {
    #[serde(rename = "projectID")]
    project_id: u64,
    #[serde(rename = "fileID")]
    file_id: u64,
}

#[derive(Clone)]
pub struct ModpackManager {
    db: Database,
    profiles: ProfileManager,
    downloader: DownloadEngine,
}

impl ModpackManager {
    pub fn new(db: Database, profiles: ProfileManager, downloader: DownloadEngine) -> Self {
        Self {
            db,
            profiles,
            downloader,
        }
    }

    pub fn list_modpacks(&self) -> Result<Vec<ModpackRecord>> {
        self.db.with_conn(|conn| {
            let mut stmt = conn.prepare(
                "SELECT id, profile_id, name, author, version, description, source_format,
                        source_project_id, minecraft_version, loader, loader_version,
                        missing_deps_json, created_at, updated_at
                 FROM modpacks ORDER BY updated_at DESC",
            )?;
            let rows = stmt
                .query_map([], |r| {
                    let missing_raw: String = r.get(11)?;
                    Ok(ModpackRecord {
                        id: r.get(0)?,
                        profile_id: r.get(1)?,
                        name: r.get(2)?,
                        author: r.get(3)?,
                        version: r.get(4)?,
                        description: r.get(5)?,
                        source_format: r.get(6)?,
                        source_project_id: r.get(7)?,
                        minecraft_version: r.get(8)?,
                        loader: r.get(9)?,
                        loader_version: r.get(10)?,
                        missing_deps: serde_json::from_str(&missing_raw).unwrap_or_default(),
                        created_at: r.get(12)?,
                        updated_at: r.get(13)?,
                    })
                })?
                .collect::<std::result::Result<Vec<_>, _>>()?;
            Ok(rows)
        })
    }

    pub fn create_custom_modpack(&self, input: CreateModpackInput) -> Result<ModpackRecord> {
        let profile = self.profiles.create_profile(CreateProfileInput {
            name: input.name.clone(),
            icon: Some("package".into()),
            minecraft_version: input.minecraft_version.clone(),
            loader: input.loader.clone(),
            loader_version: input.loader_version.clone(),
            java_path: None,
            ram_min_mb: Some(2048),
            ram_max_mb: Some(6144),
            resolution_width: None,
            resolution_height: None,
            fullscreen: None,
            jvm_args: None,
            performance_preset: Some("balanced".into()),
            notes: input.description.clone(),
        })?;
        let now = Utc::now().to_rfc3339();
        let rec = ModpackRecord {
            id: Uuid::new_v4().to_string(),
            profile_id: profile.id,
            name: input.name,
            author: input.author.unwrap_or_else(|| "Local".into()),
            version: input.version.unwrap_or_else(|| "1.0.0".into()),
            description: input.description.unwrap_or_default(),
            source_format: "custom".into(),
            source_project_id: None,
            minecraft_version: input.minecraft_version,
            loader: input.loader.to_ascii_lowercase(),
            loader_version: input.loader_version,
            missing_deps: vec![],
            created_at: now.clone(),
            updated_at: now,
        };
        self.insert_record(&rec, "{}")?;
        Ok(rec)
    }

    /// Imports a Modrinth `.mrpack` archive strictly:
    /// - validates paths, symlinks, and zip-bomb limits
    /// - propagates every extraction error (never silently ignores overrides/client-overrides)
    /// - skips overwriting existing user files safely
    /// - validates SHA-1/SHA-512 hashes on downloaded files
    /// - rolls back profile + directory cleanly if extraction or downloads fail
    pub async fn import_mrpack(
        &self,
        archive_path: &Path,
        app: Option<&AppHandle>,
    ) -> Result<ModpackRecord> {
        let emit_progress = |stage: &str, percent: u32, detail: &str| {
            if let Some(a) = app {
                let _ = a.emit(
                    "modpack:import-progress",
                    serde_json::json!({
                        "stage": stage,
                        "percent": percent,
                        "detail": detail,
                    }),
                );
            }
        };

        emit_progress("reading", 10, "Reading modrinth.index.json...");
        let file = File::open(archive_path)?;
        let mut zip = ZipArchive::new(file)?;
        let mut index_str = String::new();
        zip.by_name("modrinth.index.json")
            .map_err(|_| {
                LauncherError::Archive("Invalid .mrpack: missing modrinth.index.json".into())
            })?
            .read_to_string(&mut index_str)?;
        drop(zip);

        let index: MrPackIndex = serde_json::from_str(&index_str)?;
        let mc_version = index
            .dependencies
            .get("minecraft")
            .cloned()
            .ok_or_else(|| {
                LauncherError::Validation(
                    "Modpack index missing Minecraft version dependency".into(),
                )
            })?;

        let (loader, loader_version) = if let Some(v) = index.dependencies.get("fabric-loader") {
            ("fabric".to_string(), Some(v.clone()))
        } else if let Some(v) = index.dependencies.get("quilt-loader") {
            ("quilt".to_string(), Some(v.clone()))
        } else if let Some(v) = index.dependencies.get("neoforge") {
            ("neoforge".to_string(), Some(v.clone()))
        } else if let Some(v) = index.dependencies.get("forge") {
            ("forge".to_string(), Some(v.clone()))
        } else {
            ("vanilla".to_string(), None)
        };

        let profile = self.profiles.create_profile(CreateProfileInput {
            name: index.name.clone(),
            icon: Some("package".into()),
            minecraft_version: mc_version.clone(),
            loader: loader.clone(),
            loader_version: loader_version.clone(),
            java_path: None,
            ram_min_mb: Some(2048),
            ram_max_mb: Some(6144),
            resolution_width: None,
            resolution_height: None,
            fullscreen: None,
            jvm_args: None,
            performance_preset: Some("balanced".into()),
            notes: index.summary.clone(),
        })?;
        let game_dir = PathBuf::from(&profile.game_dir);

        // Extract overrides/ and client-overrides/ strictly — propagate ANY error and rollback!
        emit_progress("extracting", 25, "Extracting overrides safely...");
        if let Err(err) =
            safe_extract_zip_with_options(archive_path, &game_dir, Some("overrides/"), true)
        {
            let _ = self.profiles.delete_profile(&profile.id, true);
            return Err(err);
        }
        emit_progress("extracting", 40, "Extracting client-overrides safely...");
        if let Err(err) =
            safe_extract_zip_with_options(archive_path, &game_dir, Some("client-overrides/"), true)
        {
            let _ = self.profiles.delete_profile(&profile.id, true);
            return Err(err);
        }

        // Prepare and verify download requests
        let mut reqs = Vec::new();
        let mut missing = Vec::new();
        for f in index.files {
            let dest = game_dir.join(&f.path);
            if ensure_under_root(&game_dir, &dest).is_err() {
                let _ = self.profiles.delete_profile(&profile.id, true);
                return Err(LauncherError::Security(format!(
                    "Blocked unsafe modpack file path: {}",
                    f.path
                )));
            }
            if dest.exists() {
                continue;
            }
            let Some(url) = f.downloads.first().cloned() else {
                missing.push(format!("No download URL for {}", f.path));
                continue;
            };
            let hash = f
                .hashes
                .get("sha512")
                .or_else(|| f.hashes.get("sha1"))
                .cloned();
            if hash.is_none() {
                missing.push(format!("No SHA-1/SHA-512 hash provided for {}", f.path));
            }
            reqs.push(DownloadRequest {
                label: f.path,
                url,
                dest_path: dest,
                expected_hash: hash,
            });
        }

        if !reqs.is_empty() {
            emit_progress(
                "downloading",
                55,
                &format!("Downloading {} modpack file(s)...", reqs.len()),
            );
            if let Err(err) = self
                .downloader
                .download_batch(reqs, app.cloned(), None)
                .await
            {
                let _ = self.profiles.delete_profile(&profile.id, true);
                return Err(err);
            }
        }

        let now = Utc::now().to_rfc3339();
        let rec = ModpackRecord {
            id: Uuid::new_v4().to_string(),
            profile_id: profile.id.clone(),
            name: index.name,
            author: "Modrinth Pack".into(),
            version: index.version_id.unwrap_or_else(|| "1.0.0".into()),
            description: index.summary.unwrap_or_default(),
            source_format: "mrpack".into(),
            source_project_id: None,
            minecraft_version: mc_version,
            loader,
            loader_version,
            missing_deps: missing,
            created_at: now.clone(),
            updated_at: now,
        };
        if let Err(err) = self.insert_record(&rec, &index_str) {
            let _ = self.profiles.delete_profile(&profile.id, true);
            return Err(err);
        }

        emit_progress("done", 100, "Modpack import completed.");
        Ok(rec)
    }

    /// Imports CurseForge `manifest.json` metadata & overrides safely with strict error propagation
    /// and rollback on extraction failure. Flags referenced files cleanly when CF API key is absent.
    pub fn import_curseforge_zip(&self, archive_path: &Path) -> Result<ModpackRecord> {
        let file = File::open(archive_path)?;
        let mut zip = ZipArchive::new(file)?;
        let mut manifest_raw = String::new();
        zip.by_name("manifest.json")
            .map_err(|_| {
                LauncherError::Archive("Invalid CurseForge pack: missing manifest.json".into())
            })?
            .read_to_string(&mut manifest_raw)?;
        drop(zip);

        let manifest: CurseForgeManifest = serde_json::from_str(&manifest_raw)?;
        let primary_loader = manifest
            .minecraft
            .mod_loaders
            .iter()
            .find(|l| l.primary == Some(true))
            .or_else(|| manifest.minecraft.mod_loaders.first());

        let (loader, loader_version): (String, Option<String>) = match primary_loader
            .map(|l| l.id.as_str())
        {
            Some(s) if s.starts_with("fabric-") => ("fabric".into(), Some(s[7..].to_string())),
            Some(s) if s.starts_with("quilt-") => ("quilt".into(), Some(s[6..].to_string())),
            Some(s) if s.starts_with("neoforge-") => ("neoforge".into(), Some(s[9..].to_string())),
            Some(s) if s.starts_with("forge-") => ("forge".into(), Some(s[6..].to_string())),
            _ => ("vanilla".into(), None),
        };

        let profile = self.profiles.create_profile(CreateProfileInput {
            name: manifest.name.clone(),
            icon: Some("package".into()),
            minecraft_version: manifest.minecraft.version.clone(),
            loader: loader.clone(),
            loader_version: loader_version.clone(),
            java_path: None,
            ram_min_mb: Some(2048),
            ram_max_mb: Some(6144),
            resolution_width: None,
            resolution_height: None,
            fullscreen: None,
            jvm_args: None,
            performance_preset: Some("balanced".into()),
            notes: None,
        })?;
        let game_dir = PathBuf::from(&profile.game_dir);

        if let Err(err) =
            safe_extract_zip_with_options(archive_path, &game_dir, Some("overrides/"), true)
        {
            let _ = self.profiles.delete_profile(&profile.id, true);
            return Err(err);
        }

        let missing: Vec<String> = manifest
            .files
            .iter()
            .map(|f| format!("curseforge:{}:{}", f.project_id, f.file_id))
            .collect();

        let now = Utc::now().to_rfc3339();
        let rec = ModpackRecord {
            id: Uuid::new_v4().to_string(),
            profile_id: profile.id.clone(),
            name: manifest.name,
            author: manifest.author.unwrap_or_else(|| "CurseForge".into()),
            version: manifest.version.unwrap_or_else(|| "1.0.0".into()),
            description: "Imported CurseForge manifest. Configure a CurseForge API key to resolve referenced mod files.".into(),
            source_format: "curseforge".into(),
            source_project_id: None,
            minecraft_version: manifest.minecraft.version,
            loader,
            loader_version,
            missing_deps: missing,
            created_at: now.clone(),
            updated_at: now,
        };
        if let Err(err) = self.insert_record(&rec, &manifest_raw) {
            let _ = self.profiles.delete_profile(&profile.id, true);
            return Err(err);
        }
        Ok(rec)
    }

    pub fn export_mrpack(&self, modpack_id: &str, dest_path: &Path) -> Result<PathBuf> {
        let pack = self
            .list_modpacks()?
            .into_iter()
            .find(|p| p.id == modpack_id)
            .ok_or_else(|| LauncherError::NotFound("Modpack not found".into()))?;
        let profile = self.profiles.get_profile(&pack.profile_id)?;
        let game_dir = PathBuf::from(&profile.game_dir);

        let mut deps = serde_json::Map::new();
        deps.insert(
            "minecraft".into(),
            serde_json::Value::String(pack.minecraft_version),
        );
        if let Some(lv) = pack.loader_version {
            let key = match pack.loader.as_str() {
                "fabric" => "fabric-loader",
                "quilt" => "quilt-loader",
                "neoforge" => "neoforge",
                "forge" => "forge",
                _ => "minecraft",
            };
            deps.insert(key.into(), serde_json::Value::String(lv));
        }

        let index = serde_json::json!({
            "formatVersion": 1,
            "game": "minecraft",
            "versionId": pack.version,
            "name": pack.name,
            "summary": pack.description,
            "files": [],
            "dependencies": deps,
        });

        if let Some(parent) = dest_path.parent() {
            fs::create_dir_all(parent)?;
        }
        let file = File::create(dest_path)?;
        let mut zip = zip::ZipWriter::new(file);
        let opts = SimpleFileOptions::default();
        zip.start_file("modrinth.index.json", opts)?;
        zip.write_all(serde_json::to_string_pretty(&index)?.as_bytes())?;

        for folder in ["config", "mods"] {
            let dir = game_dir.join(folder);
            if !dir.exists() {
                continue;
            }
            for entry in walkdir::WalkDir::new(&dir)
                .into_iter()
                .filter_map(|e| e.ok())
            {
                if !entry.file_type().is_file() {
                    continue;
                }
                let rel = match entry.path().strip_prefix(&game_dir) {
                    Ok(r) => r,
                    Err(_) => continue,
                };
                let name = format!("overrides/{}", rel.to_string_lossy().replace('\\', "/"));
                zip.start_file(&name, opts)?;
                let data = fs::read(entry.path())?;
                zip.write_all(&data)?;
            }
        }
        zip.finish()?;
        Ok(dest_path.to_path_buf())
    }

    pub fn duplicate_modpack(&self, modpack_id: &str) -> Result<ModpackRecord> {
        let pack = self
            .list_modpacks()?
            .into_iter()
            .find(|p| p.id == modpack_id)
            .ok_or_else(|| LauncherError::NotFound("Modpack not found".into()))?;
        let new_profile = self
            .profiles
            .clone_profile(&pack.profile_id, Some(format!("{} (Copy)", pack.name)))?;
        let now = Utc::now().to_rfc3339();
        let copy = ModpackRecord {
            id: Uuid::new_v4().to_string(),
            profile_id: new_profile.id,
            name: format!("{} (Copy)", pack.name),
            author: pack.author,
            version: pack.version,
            description: pack.description,
            source_format: pack.source_format,
            source_project_id: pack.source_project_id,
            minecraft_version: pack.minecraft_version,
            loader: pack.loader,
            loader_version: pack.loader_version,
            missing_deps: pack.missing_deps,
            created_at: now.clone(),
            updated_at: now,
        };
        self.insert_record(&copy, "{}")?;
        Ok(copy)
    }

    pub fn delete_modpack(&self, modpack_id: &str) -> Result<()> {
        self.db.with_conn(|conn| {
            conn.execute("DELETE FROM modpacks WHERE id = ?1", params![modpack_id])?;
            Ok(())
        })
    }

    fn insert_record(&self, rec: &ModpackRecord, manifest_json: &str) -> Result<()> {
        let missing_json = serde_json::to_string(&rec.missing_deps)?;
        self.db.with_conn(|conn| {
            conn.execute(
                "INSERT INTO modpacks (id, profile_id, name, author, version, description,
                 source_format, source_project_id, minecraft_version, loader, loader_version,
                 manifest_json, missing_deps_json, created_at, updated_at)
                 VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15)",
                params![
                    rec.id,
                    rec.profile_id,
                    rec.name,
                    rec.author,
                    rec.version,
                    rec.description,
                    rec.source_format,
                    rec.source_project_id,
                    rec.minecraft_version,
                    rec.loader,
                    rec.loader_version,
                    manifest_json,
                    missing_json,
                    rec.created_at,
                    rec.updated_at,
                ],
            )?;
            Ok(())
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::modules::launcher_core::LauncherPaths;
    use tempfile::tempdir;

    #[tokio::test]
    async fn mrpack_import_rolls_back_on_zip_slip_override() {
        let dir = tempdir().unwrap();
        let paths = LauncherPaths::from_root(dir.path().to_path_buf()).unwrap();
        let db = Database::open(&paths.database).unwrap();
        let profiles = ProfileManager::new(db.clone(), paths);
        let dl = DownloadEngine::new(reqwest::Client::new(), db.clone(), 2);
        let mgr = ModpackManager::new(db, profiles.clone(), dl);

        let pack_path = dir.path().join("evil.mrpack");
        let f = File::create(&pack_path).unwrap();
        let mut z = zip::ZipWriter::new(f);
        let opts = SimpleFileOptions::default();
        z.start_file("modrinth.index.json", opts).unwrap();
        z.write_all(br#"{"name":"EvilPack","dependencies":{"minecraft":"1.21.1"},"files":[]}"#)
            .unwrap();
        z.start_file("overrides/../../escape.txt", opts).unwrap();
        z.write_all(b"boom").unwrap();
        z.finish().unwrap();

        let res = mgr.import_mrpack(&pack_path, None).await;
        assert!(matches!(res, Err(LauncherError::Security(_))));
        assert!(profiles.list_profiles().unwrap().is_empty());
        assert!(mgr.list_modpacks().unwrap().is_empty());
    }

    #[tokio::test]
    async fn mrpack_import_succeeds_and_extracts_overrides_and_client_overrides() {
        let dir = tempdir().unwrap();
        let paths = LauncherPaths::from_root(dir.path().to_path_buf()).unwrap();
        let db = Database::open(&paths.database).unwrap();
        let profiles = ProfileManager::new(db.clone(), paths);
        let dl = DownloadEngine::new(reqwest::Client::new(), db.clone(), 2);
        let mgr = ModpackManager::new(db, profiles.clone(), dl);

        let pack_path = dir.path().join("good.mrpack");
        let f = File::create(&pack_path).unwrap();
        let mut z = zip::ZipWriter::new(f);
        let opts = SimpleFileOptions::default();
        z.start_file("modrinth.index.json", opts).unwrap();
        z.write_all(
            br#"{"name":"GoodPack","versionId":"1.2.0","dependencies":{"minecraft":"1.21.1","fabric-loader":"0.16.9"},"files":[]}"#,
        )
        .unwrap();
        z.start_file("overrides/config/a.json", opts).unwrap();
        z.write_all(br#"{"a":1}"#).unwrap();
        z.start_file("client-overrides/options.txt", opts).unwrap();
        z.write_all(b"gamma:1.0").unwrap();
        z.finish().unwrap();

        let rec = mgr.import_mrpack(&pack_path, None).await.unwrap();
        assert_eq!(rec.loader, "fabric");
        let p = profiles.get_profile(&rec.profile_id).unwrap();
        let gd = PathBuf::from(p.game_dir);
        assert!(gd.join("config/a.json").exists());
        assert!(gd.join("options.txt").exists());
    }
}
