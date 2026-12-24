use crate::error::{LauncherError, Result};
use crate::modules::database::Database;
use crate::modules::download_engine::{DownloadEngine, DownloadRequest};
use crate::modules::launcher_core::sanitize_filename;
use crate::modules::mod_manager::{ModManager, ModSearchQuery};
use crate::modules::profile_manager::ProfileManager;
use chrono::Utc;
use rusqlite::params;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ShaderPackItem {
    pub id: String,
    pub profile_id: String,
    pub project_id: Option<String>,
    pub version_id: Option<String>,
    pub provider: String,
    pub name: String,
    pub file_name: String,
    pub description: String,
    pub enabled: bool,
    pub installed_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ShaderDependencyStatus {
    pub has_shader_loader: bool,
    pub detected_loader_mod: Option<String>,
    pub message: String,
}

#[derive(Clone)]
pub struct ShaderManager {
    db: Database,
    profiles: ProfileManager,
    mods: ModManager,
    downloader: DownloadEngine,
}

impl ShaderManager {
    pub fn new(
        db: Database,
        profiles: ProfileManager,
        mods: ModManager,
        downloader: DownloadEngine,
    ) -> Self {
        Self {
            db,
            profiles,
            mods,
            downloader,
        }
    }

    pub fn list_shaders(&self, profile_id: &str) -> Result<Vec<ShaderPackItem>> {
        self.db.with_conn(|conn| {
            let mut stmt = conn.prepare(
                "SELECT id, profile_id, project_id, version_id, provider, name, file_name,
                        description, enabled, installed_at
                 FROM shaders WHERE profile_id = ?1 ORDER BY name ASC",
            )?;
            let rows = stmt
                .query_map(params![profile_id], |r| {
                    Ok(ShaderPackItem {
                        id: r.get(0)?,
                        profile_id: r.get(1)?,
                        project_id: r.get(2)?,
                        version_id: r.get(3)?,
                        provider: r.get(4)?,
                        name: r.get(5)?,
                        file_name: r.get(6)?,
                        description: r.get(7)?,
                        enabled: r.get::<_, i64>(8)? != 0,
                        installed_at: r.get(9)?,
                    })
                })?
                .collect::<std::result::Result<Vec<_>, _>>()?;
            Ok(rows)
        })
    }

    pub fn check_shader_loader_dependency(
        &self,
        profile_id: &str,
    ) -> Result<ShaderDependencyStatus> {
        let mods = self.mods.list_installed_mods(profile_id)?;
        let loader = mods.into_iter().find(|m| {
            m.enabled && {
                let n = m.name.to_ascii_lowercase();
                let s = m.slug.as_deref().unwrap_or_default().to_ascii_lowercase();
                n.contains("iris")
                    || s.contains("iris")
                    || n.contains("oculus")
                    || s.contains("oculus")
                    || n.contains("optifine")
            }
        });
        match loader {
            Some(m) => Ok(ShaderDependencyStatus {
                has_shader_loader: true,
                detected_loader_mod: Some(m.name.clone()),
                message: format!("Shader support ready via {}.", m.name),
            }),
            None => Ok(ShaderDependencyStatus {
                has_shader_loader: false,
                detected_loader_mod: None,
                message: "No shader-loading mod (Iris / Oculus / OptiFine) detected in this profile. Install Iris (Fabric/NeoForge) or Oculus (Forge) to render shader packs.".into(),
            }),
        }
    }

    pub async fn search_shaders(
        &self,
        query: &str,
        game_version: Option<String>,
    ) -> Result<Vec<crate::modules::mod_manager::ModSearchHit>> {
        self.mods
            .search_mods(ModSearchQuery {
                query: query.to_string(),
                game_version,
                loader: None,
                category: None,
                provider: Some("modrinth".into()),
                project_type: Some("shader".into()),
                limit: Some(20),
                offset: Some(0),
            })
            .await
    }

    pub async fn install_modrinth_shader(
        &self,
        profile_id: &str,
        project_id: &str,
        app: Option<&tauri::AppHandle>,
    ) -> Result<ShaderPackItem> {
        let profile = self.profiles.get_profile(profile_id)?;
        let dir = PathBuf::from(&profile.game_dir).join("shaderpacks");
        fs::create_dir_all(&dir)?;

        let versions = self
            .mods
            .get_modrinth_versions(project_id, Some(&profile.minecraft_version), None)
            .await?;
        let chosen = versions
            .first()
            .ok_or_else(|| LauncherError::NotFound("No compatible shader version found".into()))?;

        let file_name = sanitize_filename(&chosen.file_name)?;
        let dest = dir.join(&file_name);
        self.downloader
            .download_file(
                DownloadRequest {
                    label: format!("Shader: {}", chosen.name),
                    url: chosen.file_url.clone(),
                    dest_path: dest,
                    expected_hash: chosen.file_sha1.clone(),
                },
                None,
                app,
            )
            .await?;

        let now = Utc::now().to_rfc3339();
        let item = ShaderPackItem {
            id: Uuid::new_v4().to_string(),
            profile_id: profile_id.to_string(),
            project_id: Some(project_id.to_string()),
            version_id: Some(chosen.id.clone()),
            provider: "modrinth".into(),
            name: chosen.name.clone(),
            file_name,
            description: String::new(),
            enabled: false,
            installed_at: now,
        };
        self.insert_shader(&item)?;
        Ok(item)
    }

    pub fn import_local_shader(
        &self,
        profile_id: &str,
        source_zip: &Path,
    ) -> Result<ShaderPackItem> {
        let profile = self.profiles.get_profile(profile_id)?;
        let dir = PathBuf::from(&profile.game_dir).join("shaderpacks");
        fs::create_dir_all(&dir)?;
        let file_name = sanitize_filename(
            source_zip
                .file_name()
                .and_then(|s| s.to_str())
                .ok_or_else(|| LauncherError::Validation("Invalid shader file".into()))?,
        )?;
        let dest = dir.join(&file_name);
        fs::copy(source_zip, &dest)?;
        let name = file_name.trim_end_matches(".zip").replace(['_', '-'], " ");
        let item = ShaderPackItem {
            id: Uuid::new_v4().to_string(),
            profile_id: profile_id.to_string(),
            project_id: None,
            version_id: None,
            provider: "local".into(),
            name,
            file_name,
            description: "Imported local shader pack".into(),
            enabled: false,
            installed_at: Utc::now().to_rfc3339(),
        };
        self.insert_shader(&item)?;
        Ok(item)
    }

    pub fn remove_shader(&self, shader_id: &str) -> Result<()> {
        let (profile_id, file_name): (String, String) = self.db.with_conn(|conn| {
            conn.query_row(
                "SELECT profile_id, file_name FROM shaders WHERE id = ?1",
                params![shader_id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .map_err(|_| LauncherError::NotFound("Shader pack not found".into()))
        })?;
        let profile = self.profiles.get_profile(&profile_id)?;
        let path = PathBuf::from(&profile.game_dir)
            .join("shaderpacks")
            .join(&file_name);
        if path.exists() {
            fs::remove_file(path)?;
        }
        self.db.with_conn(|conn| {
            conn.execute("DELETE FROM shaders WHERE id = ?1", params![shader_id])?;
            Ok(())
        })
    }

    fn insert_shader(&self, s: &ShaderPackItem) -> Result<()> {
        self.db.with_conn(|conn| {
            conn.execute(
                "INSERT INTO shaders (id, profile_id, project_id, version_id, provider, name,
                 file_name, description, enabled, installed_at)
                 VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10)",
                params![
                    s.id,
                    s.profile_id,
                    s.project_id,
                    s.version_id,
                    s.provider,
                    s.name,
                    s.file_name,
                    s.description,
                    if s.enabled { 1 } else { 0 },
                    s.installed_at,
                ],
            )?;
            Ok(())
        })
    }
}
