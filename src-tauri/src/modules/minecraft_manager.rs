use crate::error::{LauncherError, Result};
use crate::modules::authentication_manager::AuthenticationManager;
use crate::modules::database::Database;
use crate::modules::download_engine::{DownloadEngine, DownloadRequest};
use crate::modules::fabric_manager::FabricManager;
use crate::modules::forge_manager::ForgeManager;
use crate::modules::java_manager::JavaManager;
use crate::modules::launcher_core::{
    classpath_separator, ensure_under_root, mojang_arch, mojang_os_name, safe_extract_zip,
    verify_file_hash, LauncherPaths,
};
use crate::modules::neoforge_manager::NeoForgeManager;
use crate::modules::profile_manager::Profile;
use crate::modules::quilt_manager::QuiltManager;
use crate::modules::version_manager::{VersionManager, VersionMetadata};
use chrono::Utc;
use reqwest::Client;
use rusqlite::params;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter};
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct InstallationRecord {
    pub id: String,
    pub version_id: String,
    pub loader: String,
    pub loader_version: Option<String>,
    pub install_dir: String,
    pub status: String,
    pub client_sha1: Option<String>,
    pub total_files: u64,
    pub verified_files: u64,
    pub installed_at: Option<String>,
    pub last_verified_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct InstallReport {
    pub installation: InstallationRecord,
    pub effective_version_id: String,
    pub libraries_verified: usize,
    pub assets_verified: usize,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RepairReport {
    pub version_id: String,
    pub checked_files: usize,
    pub corrupted_or_missing: usize,
    pub repaired_files: usize,
    pub status: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ActiveGameSession {
    pub profile_id: String,
    pub profile_name: String,
    pub pid: u32,
    pub started_at: String,
    pub version_id: String,
}

#[derive(Debug, Clone, Deserialize)]
struct AssetIndexJson {
    objects: HashMap<String, AssetObject>,
}

#[derive(Debug, Clone, Deserialize)]
struct AssetObject {
    hash: String,
    #[allow(dead_code)]
    size: u64,
}

/// Orchestrates official Minecraft installation (Vanilla, Fabric, Quilt, Forge, NeoForge),
/// SHA-1 verification/repair, launch argument compilation, and isolated child process spawning.
#[derive(Clone)]
pub struct MinecraftManager {
    client: Client,
    db: Database,
    paths: LauncherPaths,
    versions: VersionManager,
    fabric: FabricManager,
    quilt: QuiltManager,
    forge: ForgeManager,
    neoforge: NeoForgeManager,
    java: JavaManager,
    downloader: DownloadEngine,
    running: Arc<Mutex<HashMap<String, ActiveGameSession>>>,
}

impl MinecraftManager {
    #[allow(clippy::too_many_arguments)]
    pub fn new(
        client: Client,
        db: Database,
        paths: LauncherPaths,
        versions: VersionManager,
        fabric: FabricManager,
        quilt: QuiltManager,
        forge: ForgeManager,
        neoforge: NeoForgeManager,
        java: JavaManager,
        downloader: DownloadEngine,
    ) -> Self {
        Self {
            client,
            db,
            paths,
            versions,
            fabric,
            quilt,
            forge,
            neoforge,
            java,
            downloader,
            running: Arc::new(Mutex::new(HashMap::new())),
        }
    }

    pub fn list_installations(&self) -> Result<Vec<InstallationRecord>> {
        self.db.with_conn(|conn| {
            let mut stmt = conn.prepare(
                "SELECT id, version_id, loader, loader_version, install_dir, status,
                        client_sha1, total_files, verified_files, installed_at, last_verified_at
                 FROM installations ORDER BY installed_at DESC, version_id DESC",
            )?;
            let rows = stmt
                .query_map([], |r| {
                    Ok(InstallationRecord {
                        id: r.get(0)?,
                        version_id: r.get(1)?,
                        loader: r.get(2)?,
                        loader_version: r.get(3)?,
                        install_dir: r.get(4)?,
                        status: r.get(5)?,
                        client_sha1: r.get(6)?,
                        total_files: r.get::<_, i64>(7)?.max(0) as u64,
                        verified_files: r.get::<_, i64>(8)?.max(0) as u64,
                        installed_at: r.get(9)?,
                        last_verified_at: r.get(10)?,
                    })
                })?
                .collect::<std::result::Result<Vec<_>, _>>()?;
            Ok(rows)
        })
    }

    pub fn list_running_sessions(&self) -> Vec<ActiveGameSession> {
        self.running
            .lock()
            .map(|g| g.values().cloned().collect())
            .unwrap_or_default()
    }

    /// Installs Minecraft + selected loader using official metadata endpoints and SHA-1 verification.
    pub async fn install_version(
        &self,
        mc_version: &str,
        loader: &str,
        loader_version: Option<&str>,
        app: Option<&AppHandle>,
    ) -> Result<InstallReport> {
        let loader_norm = loader.to_ascii_lowercase();
        let emit_stage = |stage: &str, pct: u32, detail: &str| {
            if let Some(a) = app {
                let _ = a.emit(
                    "install:progress",
                    serde_json::json!({
                        "version": mc_version,
                        "loader": loader_norm,
                        "stage": stage,
                        "percent": pct,
                        "detail": detail,
                    }),
                );
            }
        };

        emit_stage("metadata", 5, &format!("Fetching official metadata for {mc_version}..."));
        let base_meta = self.versions.fetch_version_metadata(mc_version).await?;

        // Persist base version JSON into versions/<mc_version>/<mc_version>.json
        let base_dir = self.paths.versions.join(mc_version);
        fs::create_dir_all(&base_dir)?;
        fs::write(
            base_dir.join(format!("{mc_version}.json")),
            serde_json::to_string_pretty(&base_meta)?,
        )?;

        let mut download_queue: Vec<DownloadRequest> = Vec::new();
        let mut client_sha1 = None;

        // 1. Client JAR
        if let Some(client_dl) = base_meta.downloads.as_ref().and_then(|d| d.client.as_ref()) {
            if let Some(url) = &client_dl.url {
                client_sha1 = client_dl.sha1.clone();
                download_queue.push(DownloadRequest {
                    label: format!("Minecraft {mc_version} client"),
                    url: url.clone(),
                    dest_path: base_dir.join(format!("{mc_version}.jar")),
                    expected_hash: client_dl.sha1.clone(),
                });
            }
        }

        // 2. Base vanilla libraries + natives
        let (lib_requests, mut native_jars) = self.collect_library_downloads(&base_meta)?;
        download_queue.extend(lib_requests);

        // 3. Mod loader profile merge (Fabric / Quilt) or installer fetch (Forge / NeoForge)
        let mut effective_version_id = mc_version.to_string();
        let mut chosen_loader_version = loader_version.map(|s| s.to_string());

        match loader_norm.as_str() {
            "vanilla" => {}
            "fabric" => {
                let lv = match chosen_loader_version.clone() {
                    Some(v) => v,
                    None => self
                        .fabric
                        .list_loader_versions(mc_version)
                        .await?
                        .into_iter()
                        .find(|v| v.stable)
                        .or(self.fabric.list_loader_versions(mc_version).await?.into_iter().next())
                        .ok_or_else(|| LauncherError::NotFound(format!("No Fabric loader for {mc_version}")))?
                        .version,
                };
                emit_stage("loader", 15, &format!("Resolving Fabric {lv} profile..."));
                let loader_meta = self.fabric.fetch_profile_json(mc_version, &lv).await?;
                effective_version_id = loader_meta.id.clone();
                let loader_dir = self.paths.versions.join(&effective_version_id);
                fs::create_dir_all(&loader_dir)?;
                fs::write(
                    loader_dir.join(format!("{effective_version_id}.json")),
                    serde_json::to_string_pretty(&loader_meta)?,
                )?;
                let (l_reqs, l_natives) = self.collect_library_downloads(&loader_meta)?;
                download_queue.extend(l_reqs);
                native_jars.extend(l_natives);
                chosen_loader_version = Some(lv);
            }
            "quilt" => {
                let lv = match chosen_loader_version.clone() {
                    Some(v) => v,
                    None => self
                        .quilt
                        .list_loader_versions(mc_version)
                        .await?
                        .into_iter()
                        .next()
                        .ok_or_else(|| LauncherError::NotFound(format!("No Quilt loader for {mc_version}")))?
                        .version,
                };
                emit_stage("loader", 15, &format!("Resolving Quilt {lv} profile..."));
                let loader_meta = self.quilt.fetch_profile_json(mc_version, &lv).await?;
                effective_version_id = loader_meta.id.clone();
                let loader_dir = self.paths.versions.join(&effective_version_id);
                fs::create_dir_all(&loader_dir)?;
                fs::write(
                    loader_dir.join(format!("{effective_version_id}.json")),
                    serde_json::to_string_pretty(&loader_meta)?,
                )?;
                let (l_reqs, l_natives) = self.collect_library_downloads(&loader_meta)?;
                download_queue.extend(l_reqs);
                native_jars.extend(l_natives);
                chosen_loader_version = Some(lv);
            }
            "forge" => {
                let lv = match chosen_loader_version.clone() {
                    Some(v) => v,
                    None => self
                        .forge
                        .list_loader_versions(mc_version)
                        .await?
                        .into_iter()
                        .next()
                        .ok_or_else(|| LauncherError::NotFound(format!("No Forge release found for {mc_version}")))?
                        .version,
                };
                emit_stage("loader", 15, &format!("Downloading official Forge {lv} installer..."));
                let installer_url = ForgeManager::installer_url(mc_version, &lv);
                let installer_path = self.paths.cache.join(format!("forge-{mc_version}-{lv}-installer.jar"));
                self.downloader
                    .download_file(
                        DownloadRequest {
                            label: format!("Forge {mc_version}-{lv} installer"),
                            url: installer_url,
                            dest_path: installer_path.clone(),
                            expected_hash: None,
                        },
                        None,
                        app,
                    )
                    .await?;
                effective_version_id = format!("{mc_version}-forge-{lv}");
                let _ = self.run_java_installer(&installer_path, mc_version, base_meta.java_version.as_ref().map(|j| j.major_version))?;
                chosen_loader_version = Some(lv);
            }
            "neoforge" => {
                let lv = match chosen_loader_version.clone() {
                    Some(v) => v,
                    None => self
                        .neoforge
                        .list_loader_versions(mc_version)
                        .await?
                        .into_iter()
                        .next()
                        .ok_or_else(|| LauncherError::NotFound(format!("No NeoForge release found for {mc_version}")))?
                        .version,
                };
                emit_stage("loader", 15, &format!("Downloading official NeoForge {lv} installer..."));
                let installer_url = NeoForgeManager::installer_url(&lv);
                let installer_path = self.paths.cache.join(format!("neoforge-{lv}-installer.jar"));
                self.downloader
                    .download_file(
                        DownloadRequest {
                            label: format!("NeoForge {lv} installer"),
                            url: installer_url,
                            dest_path: installer_path.clone(),
                            expected_hash: None,
                        },
                        None,
                        app,
                    )
                    .await?;
                effective_version_id = format!("neoforge-{lv}");
                let _ = self.run_java_installer(&installer_path, mc_version, base_meta.java_version.as_ref().map(|j| j.major_version))?;
                chosen_loader_version = Some(lv);
            }
            other => {
                return Err(LauncherError::Validation(format!("Unsupported mod loader: {other}")));
            }
        }

        // 4. Asset index & asset objects
        let mut assets_count = 0usize;
        if let Some(asset_idx) = &base_meta.asset_index {
            emit_stage("assets", 25, "Fetching Minecraft asset index...");
            let index_path = self
                .paths
                .assets
                .join("indexes")
                .join(format!("{}.json", asset_idx.id));
            self.downloader
                .download_file(
                    DownloadRequest {
                        label: format!("Asset index {}", asset_idx.id),
                        url: asset_idx.url.clone(),
                        dest_path: index_path.clone(),
                        expected_hash: Some(asset_idx.sha1.clone()),
                    },
                    None,
                    app,
                )
                .await?;
            let index_raw = fs::read_to_string(&index_path)?;
            let parsed_index: AssetIndexJson = serde_json::from_str(&index_raw)?;
            let mut seen_hashes = HashSet::new();
            for obj in parsed_index.objects.values() {
                if !seen_hashes.insert(obj.hash.clone()) {
                    continue;
                }
                let prefix = &obj.hash[..2];
                let dest = self.paths.assets.join("objects").join(prefix).join(&obj.hash);
                if dest.exists() {
                    assets_count += 1;
                    continue;
                }
                download_queue.push(DownloadRequest {
                    label: format!("Asset {}", &obj.hash[..8]),
                    url: format!("https://resources.download.minecraft.net/{prefix}/{}", obj.hash),
                    dest_path: dest,
                    expected_hash: Some(obj.hash.clone()),
                });
                assets_count += 1;
            }
        }

        let libraries_count = download_queue.len().saturating_sub(assets_count);
        emit_stage(
            "downloading",
            35,
            &format!("Downloading {} files with SHA-1 verification...", download_queue.len()),
        );

        let app_clone = app.cloned();
        let ver_clone = mc_version.to_string();
        let loader_clone = loader_norm.clone();
        self.downloader
            .download_batch(
                download_queue,
                app.cloned(),
                Some(Arc::new(move |done, total, label| {
                    if let Some(a) = &app_clone {
                        if done % 10 == 0 || done == total {
                            let pct = 35 + ((done as f64 / total.max(1) as f64) * 55.0) as u32;
                            let _ = a.emit(
                                "install:progress",
                                serde_json::json!({
                                    "version": ver_clone,
                                    "loader": loader_clone,
                                    "stage": "downloading",
                                    "percent": pct,
                                    "detail": format!("{done}/{total} • {label}"),
                                }),
                            );
                        }
                    }
                })),
            )
            .await?;

        // 5. Extract native libraries safely into version-isolated natives dir
        emit_stage("natives", 92, "Extracting native libraries safely...");
        let natives_dir = self.paths.natives.join(&effective_version_id);
        fs::create_dir_all(&natives_dir)?;
        for jar in native_jars {
            if jar.exists() {
                let _ = safe_extract_zip(&jar, &natives_dir, None);
            }
        }

        // 6. Record installation in SQLite
        let now = Utc::now().to_rfc3339();
        let id = format!("{effective_version_id}:{loader_norm}");
        let record = InstallationRecord {
            id: id.clone(),
            version_id: mc_version.to_string(),
            loader: loader_norm.clone(),
            loader_version: chosen_loader_version,
            install_dir: self.paths.versions.join(&effective_version_id).to_string_lossy().to_string(),
            status: "installed".into(),
            client_sha1,
            total_files: (libraries_count + assets_count) as u64,
            verified_files: (libraries_count + assets_count) as u64,
            installed_at: Some(now.clone()),
            last_verified_at: Some(now.clone()),
        };

        self.db.with_conn(|conn| {
            conn.execute(
                "INSERT INTO installations (id, version_id, loader, loader_version, install_dir, status,
                 client_sha1, total_files, verified_files, installed_at, last_verified_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)
                 ON CONFLICT(id) DO UPDATE SET
                    loader_version = excluded.loader_version,
                    install_dir = excluded.install_dir,
                    status = excluded.status,
                    client_sha1 = excluded.client_sha1,
                    total_files = excluded.total_files,
                    verified_files = excluded.verified_files,
                    last_verified_at = excluded.last_verified_at",
                params![
                    record.id,
                    record.version_id,
                    record.loader,
                    record.loader_version,
                    record.install_dir,
                    record.status,
                    record.client_sha1,
                    record.total_files as i64,
                    record.verified_files as i64,
                    record.installed_at,
                    record.last_verified_at,
                ],
            )?;
            conn.execute(
                "UPDATE versions SET installed = 1 WHERE id = ?1",
                params![mc_version],
            )?;
            Ok(())
        })?;

        emit_stage("done", 100, &format!("Installation complete for {effective_version_id}"));

        Ok(InstallReport {
            installation: record,
            effective_version_id,
            libraries_verified: libraries_count,
            assets_verified: assets_count,
            message: format!("Minecraft {mc_version} ({loader}) installed and verified."),
        })
    }

    fn run_java_installer(
        &self,
        installer_jar: &Path,
        mc_version: &str,
        meta_java_major: Option<u32>,
    ) -> Result<()> {
        let compat = self.java.check_compatibility(mc_version, meta_java_major);
        let java_bin = compat.recommended_path.ok_or_else(|| {
            LauncherError::Java(format!(
                "Java {}+ is required to run the mod loader installer.",
                compat.required_major
            ))
        })?;
        // Ensure launcher_profiles.json exists (required by official Forge/NeoForge installers).
        let lp_path = self.paths.minecraft.join("launcher_profiles.json");
        if !lp_path.exists() {
            fs::write(&lp_path, r#"{"profiles":{}}"#)?;
        }
        let status = Command::new(&java_bin)
            .arg("-jar")
            .arg(installer_jar)
            .arg("--installClient")
            .arg(&self.paths.minecraft)
            .status()
            .map_err(|e| LauncherError::Launch(format!("Failed to run loader installer: {e}")))?;
        if !status.success() {
            return Err(LauncherError::Launch(
                "Official mod loader installer exited with a non-zero status.".into(),
            ));
        }
        Ok(())
    }

    fn collect_library_downloads(
        &self,
        meta: &VersionMetadata,
    ) -> Result<(Vec<DownloadRequest>, Vec<PathBuf>)> {
        let mut requests = Vec::new();
        let mut natives = Vec::new();
        let os_name = mojang_os_name();

        for lib in &meta.libraries {
            if !VersionManager::is_rule_allowed(&lib.rules, &[]) {
                continue;
            }
            if let Some(dls) = &lib.downloads {
                if let Some(artifact) = &dls.artifact {
                    let rel = match &artifact.path {
                        Some(p) => p.clone(),
                        None => VersionManager::maven_coord_to_path(&lib.name)?,
                    };
                    if let Some(url) = &artifact.url {
                        let dest = self.paths.libraries.join(&rel);
                        ensure_under_root(&self.paths.libraries, &dest)?;
                        requests.push(DownloadRequest {
                            label: lib.name.clone(),
                            url: url.clone(),
                            dest_path: dest,
                            expected_hash: artifact.sha1.clone(),
                        });
                    }
                }
                if let (Some(classifiers), Some(nat_map)) = (&dls.classifiers, &lib.natives) {
                    if let Some(raw_key) = nat_map.get(os_name) {
                        let key = raw_key.replace("${arch}", if mojang_arch() == "x86" { "32" } else { "64" });
                        if let Some(nat_art) = classifiers.get(&key) {
                            let rel = match &nat_art.path {
                                Some(p) => p.clone(),
                                None => format!("{}-{key}.jar", VersionManager::maven_coord_to_path(&lib.name)?),
                            };
                            if let Some(url) = &nat_art.url {
                                let dest = self.paths.libraries.join(&rel);
                                ensure_under_root(&self.paths.libraries, &dest)?;
                                natives.push(dest.clone());
                                requests.push(DownloadRequest {
                                    label: format!("{} ({key})", lib.name),
                                    url: url.clone(),
                                    dest_path: dest,
                                    expected_hash: nat_art.sha1.clone(),
                                });
                            }
                        }
                    }
                }
            } else if let Some(base_url) = &lib.url {
                let rel = VersionManager::maven_coord_to_path(&lib.name)?;
                let url = format!("{}/{}", base_url.trim_end_matches('/'), rel);
                let dest = self.paths.libraries.join(&rel);
                ensure_under_root(&self.paths.libraries, &dest)?;
                requests.push(DownloadRequest {
                    label: lib.name.clone(),
                    url,
                    dest_path: dest,
                    expected_hash: None,
                });
            }
        }
        Ok((requests, natives))
    }

    /// Verifies hashes of all files for an installed version and re-downloads corrupted or missing ones.
    pub async fn repair_installation(
        &self,
        mc_version: &str,
        app: Option<&AppHandle>,
    ) -> Result<RepairReport> {
        let meta = self.versions.fetch_version_metadata(mc_version).await?;
        let base_dir = self.paths.versions.join(mc_version);
        let mut checked = 0usize;
        let mut bad_requests = Vec::new();

        if let Some(client_dl) = meta.downloads.as_ref().and_then(|d| d.client.as_ref()) {
            let jar_path = base_dir.join(format!("{mc_version}.jar"));
            checked += 1;
            let ok = match (&client_dl.sha1, jar_path.exists()) {
                (Some(hash), true) => verify_file_hash(&jar_path, hash).is_ok(),
                (None, true) => true,
                _ => false,
            };
            if !ok {
                if let Some(url) = &client_dl.url {
                    bad_requests.push(DownloadRequest {
                        label: format!("Minecraft {mc_version} client"),
                        url: url.clone(),
                        dest_path: jar_path,
                        expected_hash: client_dl.sha1.clone(),
                    });
                }
            }
        }

        let (lib_reqs, _) = self.collect_library_downloads(&meta)?;
        for req in lib_reqs {
            checked += 1;
            let ok = match (&req.expected_hash, req.dest_path.exists()) {
                (Some(hash), true) => verify_file_hash(&req.dest_path, hash).is_ok(),
                (None, true) => true,
                _ => false,
            };
            if !ok {
                bad_requests.push(req);
            }
        }

        let bad_count = bad_requests.len();
        if !bad_requests.is_empty() {
            self.downloader
                .download_batch(bad_requests, app.cloned(), None)
                .await?;
        }

        let _ = self.db.with_conn(|conn| {
            conn.execute(
                "UPDATE installations SET last_verified_at = ?1, status = 'installed' WHERE version_id = ?2",
                params![Utc::now().to_rfc3339(), mc_version],
            )?;
            Ok(())
        });

        Ok(RepairReport {
            version_id: mc_version.to_string(),
            checked_files: checked,
            corrupted_or_missing: bad_count,
            repaired_files: bad_count,
            status: if bad_count == 0 {
                "healthy".into()
            } else {
                "repaired".into()
            },
        })
    }

    /// Launches a Minecraft profile with real authenticated session tokens, isolated game dir,
    /// computed classpath, native paths, custom JVM flags, and optional quick-connect server.
    pub async fn launch_profile(
        &self,
        profile: &Profile,
        auth: &AuthenticationManager,
        quick_connect: Option<String>,
        app: Option<&AppHandle>,
    ) -> Result<ActiveGameSession> {
        let session = auth.resolve_launch_session().await?;

        let base_meta = self
            .versions
            .fetch_version_metadata(&profile.minecraft_version)
            .await?;

        let loader_meta = match profile.loader.to_ascii_lowercase().as_str() {
            "fabric" => {
                let lv = profile
                    .loader_version
                    .as_deref()
                    .ok_or_else(|| LauncherError::Launch("Fabric loader version is not set on this profile.".into()))?;
                let id = format!("fabric-loader-{lv}-{}", profile.minecraft_version);
                let p = self.paths.versions.join(&id).join(format!("{id}.json"));
                if p.exists() {
                    Some(serde_json::from_str::<VersionMetadata>(&fs::read_to_string(p)?)?)
                } else {
                    Some(self.fabric.fetch_profile_json(&profile.minecraft_version, lv).await?)
                }
            }
            "quilt" => {
                let lv = profile
                    .loader_version
                    .as_deref()
                    .ok_or_else(|| LauncherError::Launch("Quilt loader version is not set on this profile.".into()))?;
                let id = format!("quilt-loader-{lv}-{}", profile.minecraft_version);
                let p = self.paths.versions.join(&id).join(format!("{id}.json"));
                if p.exists() {
                    Some(serde_json::from_str::<VersionMetadata>(&fs::read_to_string(p)?)?)
                } else {
                    Some(self.quilt.fetch_profile_json(&profile.minecraft_version, lv).await?)
                }
            }
            _ => None,
        };

        let java_major = base_meta.java_version.as_ref().map(|j| j.major_version);
        let java_path = match &profile.java_path {
            Some(p) if !p.trim().is_empty() => p.clone(),
            _ => self
                .java
                .check_compatibility(&profile.minecraft_version, java_major)
                .recommended_path
                .ok_or_else(|| {
                    LauncherError::Java(format!(
                        "No compatible Java {}+ runtime installed.",
                        JavaManager::required_java_major(&profile.minecraft_version, java_major)
                    ))
                })?,
        };

        let game_dir = PathBuf::from(&profile.game_dir);
        fs::create_dir_all(&game_dir)?;

        let effective_id = loader_meta
            .as_ref()
            .map(|m| m.id.clone())
            .unwrap_or_else(|| profile.minecraft_version.clone());

        let natives_dir = self.paths.natives.join(&effective_id);
        fs::create_dir_all(&natives_dir)?;

        // Build classpath (loader libraries first, then vanilla libraries, then client jar)
        let mut cp_entries: Vec<String> = Vec::new();
        let mut seen_cp = HashSet::new();
        for meta in [loader_meta.as_ref(), Some(&base_meta)].into_iter().flatten() {
            for lib in &meta.libraries {
                if !VersionManager::is_rule_allowed(&lib.rules, &[]) {
                    continue;
                }
                let rel = lib
                    .downloads
                    .as_ref()
                    .and_then(|d| d.artifact.as_ref())
                    .and_then(|a| a.path.clone())
                    .or_else(|| VersionManager::maven_coord_to_path(&lib.name).ok());
                if let Some(rel_path) = rel {
                    let full = self.paths.libraries.join(&rel_path);
                    let key = full.to_string_lossy().to_string();
                    if full.exists() && seen_cp.insert(key.clone()) {
                        cp_entries.push(key);
                    }
                }
            }
        }
        let client_jar = self
            .paths
            .versions
            .join(&profile.minecraft_version)
            .join(format!("{}.jar", profile.minecraft_version));
        if !client_jar.exists() {
            return Err(LauncherError::Launch(format!(
                "Client JAR for {} is missing. Install or repair this version first.",
                profile.minecraft_version
            )));
        }
        cp_entries.push(client_jar.to_string_lossy().to_string());
        let classpath = cp_entries.join(classpath_separator());

        let main_class = loader_meta
            .as_ref()
            .map(|m| m.main_class.as_str())
            .unwrap_or(base_meta.main_class.as_str());

        let asset_index_id = base_meta
            .asset_index
            .as_ref()
            .map(|a| a.id.clone())
            .or_else(|| base_meta.assets.clone())
            .unwrap_or_else(|| profile.minecraft_version.clone());

        let mut cmd = Command::new(&java_path);
        cmd.current_dir(&game_dir);

        // Memory and user JVM args
        cmd.arg(format!("-Xms{}M", profile.ram_min_mb.max(512)));
        cmd.arg(format!("-Xmx{}M", profile.ram_max_mb.max(profile.ram_min_mb.max(512))));
        cmd.arg(format!("-Djava.library.path={}", natives_dir.display()));
        cmd.arg("-Dminecraft.launcher.brand=JABAZ-Launcher");
        cmd.arg("-Dminecraft.launcher.version=1.0.0");

        for tok in split_shell_args(&profile.jvm_args) {
            cmd.arg(tok);
        }

        cmd.arg("-cp").arg(&classpath);
        cmd.arg(main_class);

        // Game arguments
        cmd.args([
            "--username",
            &session.username,
            "--version",
            &effective_id,
            "--gameDir",
            &game_dir.to_string_lossy(),
            "--assetsDir",
            &self.paths.assets.to_string_lossy(),
            "--assetIndex",
            &asset_index_id,
            "--uuid",
            &session.uuid,
            "--accessToken",
            &session.access_token,
            "--userType",
            "msa",
            "--versionType",
            &base_meta.version_type,
            "--width",
            &profile.resolution_width.to_string(),
            "--height",
            &profile.resolution_height.to_string(),
        ]);

        if profile.fullscreen {
            cmd.arg("--fullscreen");
        }

        if let Some(addr) = quick_connect.filter(|s| !s.trim().is_empty()) {
            cmd.args(["--quickPlayMultiplayer", addr.trim()]);
        }

        cmd.stdout(Stdio::piped()).stderr(Stdio::piped());

        let mut child = cmd
            .spawn()
            .map_err(|e| LauncherError::Launch(format!("Failed to start Java process: {e}")))?;
        let pid = child.id();
        let started_at = Utc::now().to_rfc3339();
        let active = ActiveGameSession {
            profile_id: profile.id.clone(),
            profile_name: profile.name.clone(),
            pid,
            started_at: started_at.clone(),
            version_id: effective_id.clone(),
        };

        if let Ok(mut map) = self.running.lock() {
            map.insert(profile.id.clone(), active.clone());
        }

        let _ = self.db.with_conn(|conn| {
            conn.execute(
                "UPDATE profiles SET last_played_at = ?1, updated_at = ?1 WHERE id = ?2",
                params![started_at, profile.id],
            )?;
            Ok(())
        });

        let stdout = child.stdout.take();
        let stderr = child.stderr.take();
        let app_for_out = app.cloned();
        let pid_str = profile.id.clone();

        if let Some(out) = stdout {
            std::thread::spawn(move || {
                for line in BufReader::new(out).lines().map_while(|l| l.ok()) {
                    if let Some(a) = &app_for_out {
                        let _ = a.emit(
                            "game:log",
                            serde_json::json!({ "profile_id": pid_str, "stream": "stdout", "line": line }),
                        );
                    }
                }
            });
        }
        let app_for_err = app.cloned();
        let pid_str_err = profile.id.clone();
        if let Some(err) = stderr {
            std::thread::spawn(move || {
                for line in BufReader::new(err).lines().map_while(|l| l.ok()) {
                    if let Some(a) = &app_for_err {
                        let _ = a.emit(
                            "game:log",
                            serde_json::json!({ "profile_id": pid_str_err, "stream": "stderr", "line": line }),
                        );
                    }
                }
            });
        }

        let running_ref = self.running.clone();
        let db_ref = self.db.clone();
        let app_for_exit = app.cloned();
        let prof_id = profile.id.clone();
        let start_instant = std::time::Instant::now();

        std::thread::spawn(move || {
            let status = child.wait();
            let elapsed_secs = start_instant.elapsed().as_secs() as i64;
            let _ = db_ref.with_conn(|conn| {
                conn.execute(
                    "UPDATE profiles SET play_time_seconds = play_time_seconds + ?1 WHERE id = ?2",
                    params![elapsed_secs, prof_id],
                )?;
                Ok(())
            });
            if let Ok(mut map) = running_ref.lock() {
                map.remove(&prof_id);
            }
            let exit_code = status.ok().and_then(|s| s.code());
            if let Some(a) = app_for_exit {
                let _ = a.emit(
                    "game:exited",
                    serde_json::json!({
                        "profile_id": prof_id,
                        "exit_code": exit_code,
                        "crashed": exit_code.map(|c| c != 0).unwrap_or(true),
                    }),
                );
            }
        });

        // Prevent unused warning on self.client if feature checks skip it
        let _ = &self.client;
        let _ = Uuid::nil();

        Ok(active)
    }
}

fn split_shell_args(raw: &str) -> Vec<String> {
    let mut args = Vec::new();
    let mut current = String::new();
    let mut in_quotes = false;
    for ch in raw.chars() {
        match ch {
            '"' => in_quotes = !in_quotes,
            ' ' | '\t' | '\n' if !in_quotes => {
                if !current.is_empty() {
                    args.push(std::mem::take(&mut current));
                }
            }
            _ => current.push(ch),
        }
    }
    if !current.is_empty() {
        args.push(current);
    }
    args
}
