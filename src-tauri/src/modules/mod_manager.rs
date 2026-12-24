use crate::error::{LauncherError, Result};
use crate::modules::database::Database;
use crate::modules::download_engine::{DownloadEngine, DownloadRequest};
use crate::modules::launcher_core::{compute_sha1, sanitize_filename};
use crate::modules::profile_manager::ProfileManager;
use crate::modules::secure_storage::SecureStorage;
use chrono::Utc;
use reqwest::Client;
use rusqlite::params;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::PathBuf;
use std::sync::Arc;
use uuid::Uuid;

const MODRINTH_API_BASE: &str = "https://api.modrinth.com/v2";
const CURSEFORGE_API_BASE: &str = "https://api.curseforge.com/v1";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ModSearchQuery {
    pub query: String,
    pub game_version: Option<String>,
    pub loader: Option<String>,
    pub category: Option<String>,
    pub provider: Option<String>,
    pub project_type: Option<String>, // "mod" | "shader" | "resourcepack" | "modpack"
    pub limit: Option<u32>,
    pub offset: Option<u32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ModSearchHit {
    pub project_id: String,
    pub slug: String,
    pub title: String,
    pub description: String,
    pub author: String,
    pub downloads: u64,
    pub icon_url: Option<String>,
    pub categories: Vec<String>,
    pub latest_version: Option<String>,
    pub provider: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ModVersionInfo {
    pub id: String,
    pub name: String,
    pub version_number: String,
    pub game_versions: Vec<String>,
    pub loaders: Vec<String>,
    pub date_published: String,
    pub downloads: u64,
    pub file_name: String,
    pub file_url: String,
    pub file_sha1: Option<String>,
    pub dependencies: Vec<ModDependencyRef>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ModDependencyRef {
    pub project_id: Option<String>,
    pub version_id: Option<String>,
    pub dependency_type: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct InstalledMod {
    pub id: String,
    pub profile_id: String,
    pub project_id: Option<String>,
    pub version_id: Option<String>,
    pub provider: String,
    pub name: String,
    pub slug: Option<String>,
    pub version_number: String,
    pub file_name: String,
    pub file_sha1: Option<String>,
    pub enabled: bool,
    pub description: String,
    pub icon_url: Option<String>,
    pub dependencies: Vec<ModDependencyRef>,
    pub installed_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ModConflictWarning {
    pub severity: String, // "warning" | "error"
    pub title: String,
    pub detail: String,
    pub affected_mods: Vec<String>,
}

#[derive(Clone)]
pub struct ModManager {
    client: Client,
    db: Database,
    profiles: ProfileManager,
    downloader: DownloadEngine,
    secure_storage: Arc<SecureStorage>,
}

impl ModManager {
    pub fn new(
        client: Client,
        db: Database,
        profiles: ProfileManager,
        downloader: DownloadEngine,
        secure_storage: Arc<SecureStorage>,
    ) -> Self {
        Self {
            client,
            db,
            profiles,
            downloader,
            secure_storage,
        }
    }

    pub fn set_curseforge_api_key(&self, key: &str) -> Result<()> {
        let trimmed = key.trim();
        if trimmed.is_empty() {
            return self.secure_storage.delete_secret("curseforge_api_key");
        }
        self.secure_storage
            .set_secret("curseforge_api_key", trimmed)
    }

    pub fn has_curseforge_api_key(&self) -> bool {
        self.secure_storage
            .get_secret("curseforge_api_key")
            .ok()
            .flatten()
            .map(|s| !s.trim().is_empty())
            .unwrap_or(false)
    }

    pub async fn search_mods(&self, query: ModSearchQuery) -> Result<Vec<ModSearchHit>> {
        let provider = query
            .provider
            .as_deref()
            .unwrap_or("modrinth")
            .to_ascii_lowercase();
        if provider == "curseforge" {
            return self.search_curseforge(&query).await;
        }
        self.search_modrinth(&query).await
    }

    async fn search_modrinth(&self, query: &ModSearchQuery) -> Result<Vec<ModSearchHit>> {
        let ptype = query.project_type.as_deref().unwrap_or("mod");
        let mut facets: Vec<Vec<String>> = vec![vec![format!("project_type:{ptype}")]];
        if let Some(gv) = query
            .game_version
            .as_deref()
            .filter(|s| !s.trim().is_empty())
        {
            facets.push(vec![format!("versions:{gv}")]);
        }
        if let Some(ld) = query
            .loader
            .as_deref()
            .filter(|s| !s.trim().is_empty() && *s != "vanilla")
        {
            facets.push(vec![format!("categories:{ld}")]);
        }
        if let Some(cat) = query
            .category
            .as_deref()
            .filter(|s| !s.trim().is_empty() && *s != "all")
        {
            facets.push(vec![format!("categories:{cat}")]);
        }

        let limit = query.limit.unwrap_or(24).clamp(1, 50);
        let offset = query.offset.unwrap_or(0);
        let facets_str = serde_json::to_string(&facets)?;

        let url = format!(
            "{MODRINTH_API_BASE}/search?query={}&facets={}&limit={limit}&offset={offset}",
            urlencoding::encode(&query.query),
            urlencoding::encode(&facets_str)
        );
        let resp = self.client.get(&url).send().await?;
        if !resp.status().is_success() {
            return Err(LauncherError::Api {
                status: resp.status().as_u16(),
                message: "Modrinth search API request failed".into(),
            });
        }
        let body: serde_json::Value = resp.json().await?;
        let hits = body["hits"].as_array().cloned().unwrap_or_default();

        Ok(hits
            .into_iter()
            .map(|h| ModSearchHit {
                project_id: h["project_id"].as_str().unwrap_or_default().to_string(),
                slug: h["slug"].as_str().unwrap_or_default().to_string(),
                title: h["title"].as_str().unwrap_or_default().to_string(),
                description: h["description"].as_str().unwrap_or_default().to_string(),
                author: h["author"].as_str().unwrap_or("Unknown").to_string(),
                downloads: h["downloads"].as_u64().unwrap_or(0),
                icon_url: h["icon_url"]
                    .as_str()
                    .filter(|s| !s.is_empty())
                    .map(|s| s.to_string()),
                categories: h["categories"]
                    .as_array()
                    .map(|arr| {
                        arr.iter()
                            .filter_map(|v| v.as_str().map(String::from))
                            .collect()
                    })
                    .unwrap_or_default(),
                latest_version: h["latest_version"].as_str().map(String::from),
                provider: "modrinth".into(),
            })
            .collect())
    }

    async fn search_curseforge(&self, query: &ModSearchQuery) -> Result<Vec<ModSearchHit>> {
        let api_key = self
            .secure_storage
            .get_secret("curseforge_api_key")?
            .filter(|s| !s.trim().is_empty())
            .ok_or_else(|| {
                LauncherError::ConfigRequired(
                    "CurseForge API key is not configured. Add your official CurseForge Core API key in Settings -> Integrations or use Modrinth.".into(),
                )
            })?;

        let class_id = match query.project_type.as_deref() {
            Some("shader") => 6552,
            Some("resourcepack") => 12,
            Some("modpack") => 4471,
            _ => 6,
        };
        let mut url = format!(
            "{CURSEFORGE_API_BASE}/mods/search?gameId=432&classId={class_id}&searchFilter={}&pageSize={}",
            urlencoding::encode(&query.query),
            query.limit.unwrap_or(20).clamp(1, 50)
        );
        if let Some(gv) = query
            .game_version
            .as_deref()
            .filter(|s| !s.trim().is_empty())
        {
            url.push_str(&format!("&gameVersion={}", urlencoding::encode(gv)));
        }

        let resp = self
            .client
            .get(&url)
            .header("x-api-key", api_key)
            .send()
            .await?;
        if !resp.status().is_success() {
            return Err(LauncherError::Api {
                status: resp.status().as_u16(),
                message: "CurseForge API request failed. Verify your API key and rate limit."
                    .into(),
            });
        }
        let body: serde_json::Value = resp.json().await?;
        let data = body["data"].as_array().cloned().unwrap_or_default();
        Ok(data
            .into_iter()
            .map(|m| ModSearchHit {
                project_id: m["id"].as_u64().map(|v| v.to_string()).unwrap_or_default(),
                slug: m["slug"].as_str().unwrap_or_default().to_string(),
                title: m["name"].as_str().unwrap_or_default().to_string(),
                description: m["summary"].as_str().unwrap_or_default().to_string(),
                author: m["authors"]
                    .as_array()
                    .and_then(|a| a.first())
                    .and_then(|x| x["name"].as_str())
                    .unwrap_or("Unknown")
                    .to_string(),
                downloads: m["downloadCount"].as_u64().unwrap_or(0),
                icon_url: m["logo"]["thumbnailUrl"].as_str().map(String::from),
                categories: m["categories"]
                    .as_array()
                    .map(|a| {
                        a.iter()
                            .filter_map(|c| c["name"].as_str().map(String::from))
                            .collect()
                    })
                    .unwrap_or_default(),
                latest_version: None,
                provider: "curseforge".into(),
            })
            .collect())
    }

    pub async fn get_modrinth_versions(
        &self,
        project_id: &str,
        game_version: Option<&str>,
        loader: Option<&str>,
    ) -> Result<Vec<ModVersionInfo>> {
        let mut url = format!(
            "{MODRINTH_API_BASE}/project/{}/version",
            urlencoding::encode(project_id)
        );
        let mut params_list = Vec::new();
        if let Some(gv) = game_version.filter(|s| !s.is_empty()) {
            params_list.push(format!(
                "game_versions={}",
                urlencoding::encode(&serde_json::to_string(&vec![gv])?)
            ));
        }
        if let Some(ld) = loader.filter(|s| !s.is_empty() && *s != "vanilla") {
            params_list.push(format!(
                "loaders={}",
                urlencoding::encode(&serde_json::to_string(&vec![ld])?)
            ));
        }
        if !params_list.is_empty() {
            url.push('?');
            url.push_str(&params_list.join("&"));
        }

        let resp = self.client.get(&url).send().await?;
        if !resp.status().is_success() {
            return Err(LauncherError::Api {
                status: resp.status().as_u16(),
                message: "Failed to fetch Modrinth project versions".into(),
            });
        }
        let items: Vec<serde_json::Value> = resp.json().await?;
        let mut results = Vec::new();
        for v in items {
            let files = v["files"].as_array().cloned().unwrap_or_default();
            let primary = files
                .iter()
                .find(|f| f["primary"].as_bool() == Some(true))
                .or_else(|| files.first());
            let Some(file) = primary else {
                continue;
            };
            let deps = v["dependencies"]
                .as_array()
                .map(|arr| {
                    arr.iter()
                        .map(|d| ModDependencyRef {
                            project_id: d["project_id"].as_str().map(String::from),
                            version_id: d["version_id"].as_str().map(String::from),
                            dependency_type: d["dependency_type"]
                                .as_str()
                                .unwrap_or("optional")
                                .to_string(),
                        })
                        .collect()
                })
                .unwrap_or_default();

            results.push(ModVersionInfo {
                id: v["id"].as_str().unwrap_or_default().to_string(),
                name: v["name"].as_str().unwrap_or_default().to_string(),
                version_number: v["version_number"].as_str().unwrap_or_default().to_string(),
                game_versions: v["game_versions"]
                    .as_array()
                    .map(|a| {
                        a.iter()
                            .filter_map(|x| x.as_str().map(String::from))
                            .collect()
                    })
                    .unwrap_or_default(),
                loaders: v["loaders"]
                    .as_array()
                    .map(|a| {
                        a.iter()
                            .filter_map(|x| x.as_str().map(String::from))
                            .collect()
                    })
                    .unwrap_or_default(),
                date_published: v["date_published"].as_str().unwrap_or_default().to_string(),
                downloads: v["downloads"].as_u64().unwrap_or(0),
                file_name: file["filename"].as_str().unwrap_or("mod.jar").to_string(),
                file_url: file["url"].as_str().unwrap_or_default().to_string(),
                file_sha1: file["hashes"]["sha1"].as_str().map(String::from),
                dependencies: deps,
            });
        }
        Ok(results)
    }

    /// Installs a Modrinth mod into a specific isolated profile, optionally auto-installing required dependencies.
    pub async fn install_modrinth_mod(
        &self,
        profile_id: &str,
        project_id: &str,
        version_id: Option<&str>,
        install_deps: bool,
        app: Option<&tauri::AppHandle>,
    ) -> Result<Vec<InstalledMod>> {
        let profile = self.profiles.get_profile(profile_id)?;
        let mods_dir = PathBuf::from(&profile.game_dir).join("mods");
        fs::create_dir_all(&mods_dir)?;

        let mut installed_records = Vec::new();
        let mut visited = HashSet::new();
        let mut queue = vec![(project_id.to_string(), version_id.map(String::from))];

        while let Some((pid, vid_opt)) = queue.pop() {
            if !visited.insert(pid.clone()) {
                continue;
            }
            // Skip if already installed in this profile.
            if self
                .list_installed_mods(profile_id)?
                .iter()
                .any(|m| m.project_id.as_deref() == Some(pid.as_str()))
            {
                continue;
            }

            let proj_resp = self
                .client
                .get(format!(
                    "{MODRINTH_API_BASE}/project/{}",
                    urlencoding::encode(&pid)
                ))
                .send()
                .await?;
            if !proj_resp.status().is_success() {
                continue;
            }
            let proj_json: serde_json::Value = proj_resp.json().await?;
            let title = proj_json["title"].as_str().unwrap_or(&pid).to_string();
            let slug = proj_json["slug"].as_str().map(String::from);
            let description = proj_json["description"]
                .as_str()
                .unwrap_or_default()
                .to_string();
            let icon_url = proj_json["icon_url"].as_str().map(String::from);

            let versions = self
                .get_modrinth_versions(
                    &pid,
                    Some(&profile.minecraft_version),
                    Some(&profile.loader),
                )
                .await?;
            let chosen = match vid_opt {
                Some(ref vid) => versions
                    .iter()
                    .find(|v| v.id == *vid)
                    .or_else(|| versions.first()),
                None => versions.first(),
            }
            .ok_or_else(|| {
                LauncherError::NotFound(format!(
                    "No compatible version of '{title}' found for MC {} ({})",
                    profile.minecraft_version, profile.loader
                ))
            })?
            .clone();

            let safe_name = sanitize_filename(&chosen.file_name)?;
            let dest_path = mods_dir.join(&safe_name);
            if dest_path.exists() {
                return Err(LauncherError::Validation(format!(
                    "Refusing to overwrite existing file '{safe_name}'. Remove or disable it first."
                )));
            }

            self.downloader
                .download_file(
                    DownloadRequest {
                        label: format!("Mod: {title} {}", chosen.version_number),
                        url: chosen.file_url,
                        dest_path: dest_path.clone(),
                        expected_hash: chosen.file_sha1.clone(),
                    },
                    None,
                    app,
                )
                .await?;

            let now = Utc::now().to_rfc3339();
            let mod_record = InstalledMod {
                id: Uuid::new_v4().to_string(),
                profile_id: profile_id.to_string(),
                project_id: Some(pid.clone()),
                version_id: Some(chosen.id),
                provider: "modrinth".into(),
                name: title,
                slug,
                version_number: chosen.version_number,
                file_name: safe_name,
                file_sha1: chosen.file_sha1.or_else(|| compute_sha1(&dest_path).ok()),
                enabled: true,
                description,
                icon_url,
                dependencies: chosen.dependencies.clone(),
                installed_at: now.clone(),
                updated_at: now,
            };

            self.insert_mod_record(&mod_record)?;
            installed_records.push(mod_record);

            if install_deps {
                for dep in chosen.dependencies {
                    if dep.dependency_type == "required" {
                        if let Some(dep_pid) = dep.project_id {
                            queue.push((dep_pid, dep.version_id));
                        }
                    }
                }
            }
        }
        Ok(installed_records)
    }

    pub fn list_installed_mods(&self, profile_id: &str) -> Result<Vec<InstalledMod>> {
        self.db.with_conn(|conn| {
            let mut stmt = conn.prepare(
                "SELECT id, profile_id, project_id, version_id, provider, name, slug,
                        version_number, file_name, file_sha1, enabled, description, icon_url,
                        dependencies_json, installed_at, updated_at
                 FROM mods WHERE profile_id = ?1 ORDER BY name ASC",
            )?;
            let rows = stmt
                .query_map(params![profile_id], |r| {
                    let deps_raw: String = r.get(13)?;
                    let deps: Vec<ModDependencyRef> =
                        serde_json::from_str(&deps_raw).unwrap_or_default();
                    Ok(InstalledMod {
                        id: r.get(0)?,
                        profile_id: r.get(1)?,
                        project_id: r.get(2)?,
                        version_id: r.get(3)?,
                        provider: r.get(4)?,
                        name: r.get(5)?,
                        slug: r.get(6)?,
                        version_number: r.get(7)?,
                        file_name: r.get(8)?,
                        file_sha1: r.get(9)?,
                        enabled: r.get::<_, i64>(10)? != 0,
                        description: r.get(11)?,
                        icon_url: r.get(12)?,
                        dependencies: deps,
                        installed_at: r.get(14)?,
                        updated_at: r.get(15)?,
                    })
                })?
                .collect::<std::result::Result<Vec<_>, _>>()?;
            Ok(rows)
        })
    }

    pub fn toggle_mod(&self, mod_id: &str, enabled: bool) -> Result<InstalledMod> {
        let mut item = self.get_mod(mod_id)?;
        let profile = self.profiles.get_profile(&item.profile_id)?;
        let mods_dir = PathBuf::from(&profile.game_dir).join("mods");

        let current_name = item.file_name.clone();
        let target_name = if enabled {
            current_name
                .strip_suffix(".disabled")
                .unwrap_or(&current_name)
                .to_string()
        } else if current_name.ends_with(".disabled") {
            current_name.clone()
        } else {
            format!("{current_name}.disabled")
        };

        let src = mods_dir.join(&current_name);
        let dst = mods_dir.join(&target_name);
        if src.exists() && src != dst {
            fs::rename(&src, &dst)?;
        }

        item.enabled = enabled;
        item.file_name = target_name;
        item.updated_at = Utc::now().to_rfc3339();
        self.db.with_conn(|conn| {
            conn.execute(
                "UPDATE mods SET enabled = ?1, file_name = ?2, updated_at = ?3 WHERE id = ?4",
                params![
                    if enabled { 1 } else { 0 },
                    item.file_name,
                    item.updated_at,
                    item.id
                ],
            )?;
            Ok(())
        })?;
        Ok(item)
    }

    pub fn remove_mod(&self, mod_id: &str) -> Result<()> {
        let item = self.get_mod(mod_id)?;
        let profile = self.profiles.get_profile(&item.profile_id)?;
        let mods_dir = PathBuf::from(&profile.game_dir).join("mods");
        let path = mods_dir.join(&item.file_name);
        crate::modules::launcher_core::ensure_under_root(&mods_dir, &path)?;
        if path.exists() {
            let backup_dir = PathBuf::from(&profile.game_dir)
                .join(".jabaz_backups")
                .join("mods");
            if fs::create_dir_all(&backup_dir).is_ok() {
                let _ = fs::copy(&path, backup_dir.join(&item.file_name));
            }
            fs::remove_file(path)?;
        }
        self.db.with_conn(|conn| {
            conn.execute("DELETE FROM mods WHERE id = ?1", params![mod_id])?;
            Ok(())
        })
    }

    pub fn check_conflicts(&self, profile_id: &str) -> Result<Vec<ModConflictWarning>> {
        let mods = self.list_installed_mods(profile_id)?;
        let mut warnings = Vec::new();
        let mut by_slug: HashMap<String, Vec<String>> = HashMap::new();
        let installed_projects: HashSet<String> = mods
            .iter()
            .filter(|m| m.enabled)
            .filter_map(|m| m.project_id.clone())
            .collect();

        for m in mods.iter().filter(|m| m.enabled) {
            if let Some(slug) = &m.slug {
                by_slug
                    .entry(slug.clone())
                    .or_default()
                    .push(m.name.clone());
            }
            for dep in &m.dependencies {
                if dep.dependency_type == "required" {
                    if let Some(dp) = &dep.project_id {
                        if !installed_projects.contains(dp) {
                            warnings.push(ModConflictWarning {
                                severity: "warning".into(),
                                title: format!("Missing required dependency for {}", m.name),
                                detail: format!(
                                    "Dependency project ID '{dp}' is not installed or is disabled."
                                ),
                                affected_mods: vec![m.name.clone()],
                            });
                        }
                    }
                } else if dep.dependency_type == "incompatible" {
                    if let Some(dp) = &dep.project_id {
                        if installed_projects.contains(dp) {
                            warnings.push(ModConflictWarning {
                                severity: "error".into(),
                                title: format!("Incompatible mod detected for {}", m.name),
                                detail: format!("Conflicts with installed project ID '{dp}'."),
                                affected_mods: vec![m.name.clone(), dp.clone()],
                            });
                        }
                    }
                }
            }
        }

        for (slug, names) in by_slug {
            if names.len() > 1 {
                warnings.push(ModConflictWarning {
                    severity: "error".into(),
                    title: format!("Duplicate mod '{slug}'"),
                    detail: "Multiple copies of the same mod are enabled in this profile.".into(),
                    affected_mods: names,
                });
            }
        }
        Ok(warnings)
    }

    pub async fn update_all_mods(
        &self,
        profile_id: &str,
        app: Option<&tauri::AppHandle>,
    ) -> Result<usize> {
        let profile = self.profiles.get_profile(profile_id)?;
        let installed = self.list_installed_mods(profile_id)?;
        let mods_dir = PathBuf::from(&profile.game_dir).join("mods");
        let mut updated_count = 0usize;

        for m in installed {
            if m.provider != "modrinth" {
                continue;
            }
            let Some(pid) = m.project_id.clone() else {
                continue;
            };
            let versions = self
                .get_modrinth_versions(
                    &pid,
                    Some(&profile.minecraft_version),
                    Some(&profile.loader),
                )
                .await?;
            let Some(latest) = versions.first() else {
                continue;
            };
            if m.version_id.as_deref() == Some(latest.id.as_str()) {
                continue;
            }
            let safe_name = sanitize_filename(&latest.file_name)?;
            let new_dest = mods_dir.join(if m.enabled {
                safe_name.clone()
            } else {
                format!("{safe_name}.disabled")
            });
            self.downloader
                .download_file(
                    DownloadRequest {
                        label: format!("Update {} -> {}", m.name, latest.version_number),
                        url: latest.file_url.clone(),
                        dest_path: new_dest,
                        expected_hash: latest.file_sha1.clone(),
                    },
                    None,
                    app,
                )
                .await?;
            let old_path = mods_dir.join(&m.file_name);
            if old_path.exists() && m.file_name != safe_name {
                let _ = fs::remove_file(old_path);
            }
            let now = Utc::now().to_rfc3339();
            self.db.with_conn(|conn| {
                conn.execute(
                    "UPDATE mods SET version_id=?1, version_number=?2, file_name=?3,
                     file_sha1=?4, updated_at=?5 WHERE id=?6",
                    params![
                        latest.id,
                        latest.version_number,
                        if m.enabled {
                            safe_name
                        } else {
                            format!("{safe_name}.disabled")
                        },
                        latest.file_sha1,
                        now,
                        m.id,
                    ],
                )?;
                Ok(())
            })?;
            updated_count += 1;
        }
        Ok(updated_count)
    }

    fn get_mod(&self, mod_id: &str) -> Result<InstalledMod> {
        self.db.with_conn(|conn| {
            conn.query_row(
                "SELECT id, profile_id, project_id, version_id, provider, name, slug,
                        version_number, file_name, file_sha1, enabled, description, icon_url,
                        dependencies_json, installed_at, updated_at
                 FROM mods WHERE id = ?1",
                params![mod_id],
                |r| {
                    let deps_raw: String = r.get(13)?;
                    Ok(InstalledMod {
                        id: r.get(0)?,
                        profile_id: r.get(1)?,
                        project_id: r.get(2)?,
                        version_id: r.get(3)?,
                        provider: r.get(4)?,
                        name: r.get(5)?,
                        slug: r.get(6)?,
                        version_number: r.get(7)?,
                        file_name: r.get(8)?,
                        file_sha1: r.get(9)?,
                        enabled: r.get::<_, i64>(10)? != 0,
                        description: r.get(11)?,
                        icon_url: r.get(12)?,
                        dependencies: serde_json::from_str(&deps_raw).unwrap_or_default(),
                        installed_at: r.get(14)?,
                        updated_at: r.get(15)?,
                    })
                },
            )
            .map_err(|_| LauncherError::NotFound("Mod not found".into()))
        })
    }

    fn insert_mod_record(&self, m: &InstalledMod) -> Result<()> {
        let deps_json = serde_json::to_string(&m.dependencies)?;
        self.db.with_conn(|conn| {
            conn.execute(
                "INSERT INTO mods (id, profile_id, project_id, version_id, provider, name, slug,
                 version_number, file_name, file_sha1, enabled, description, icon_url,
                 dependencies_json, installed_at, updated_at)
                 VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16)",
                params![
                    m.id,
                    m.profile_id,
                    m.project_id,
                    m.version_id,
                    m.provider,
                    m.name,
                    m.slug,
                    m.version_number,
                    m.file_name,
                    m.file_sha1,
                    if m.enabled { 1 } else { 0 },
                    m.description,
                    m.icon_url,
                    deps_json,
                    m.installed_at,
                    m.updated_at,
                ],
            )?;
            Ok(())
        })
    }
}
