use crate::error::{LauncherError, Result};
use crate::modules::authentication_manager::{AuthenticationManager, LaunchAuthSession};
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

/// Complete launch specification generated before spawning Java so every loader
/// (Vanilla, Fabric, Quilt, Forge, NeoForge) can be thoroughly unit-tested offline.
#[derive(Debug, Clone)]
pub struct LaunchCommandSpec {
    pub java_path: String,
    pub game_dir: PathBuf,
    pub effective_version_id: String,
    pub main_class: String,
    pub jvm_args: Vec<String>,
    pub game_args: Vec<String>,
}

/// Orchestrates official Minecraft installation (Vanilla, Fabric, Quilt, Forge, NeoForge),
/// SHA-1 verification/repair, full metadata inheritance & argument substitution, and isolated launch.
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

        emit_stage(
            "metadata",
            5,
            &format!("Fetching official metadata for {mc_version}..."),
        );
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

        // 2. Logging config XML (official Log4j2 config when provided by Mojang metadata)
        if let Some(log_cfg) = base_meta.logging.as_ref().and_then(|l| l.client.as_ref()) {
            let dest = self.paths.assets.join("log_configs").join(&log_cfg.file.id);
            ensure_under_root(&self.paths.assets, &dest)?;
            download_queue.push(DownloadRequest {
                label: format!("Logging config {}", log_cfg.file.id),
                url: log_cfg.file.url.clone(),
                dest_path: dest,
                expected_hash: Some(log_cfg.file.sha1.clone()),
            });
        }

        // 3. Base vanilla libraries + natives
        let (lib_requests, mut native_jars) = self.collect_library_downloads(&base_meta)?;
        download_queue.extend(lib_requests);

        // 4. Mod loader profile merge (Fabric / Quilt) or installer execution (Forge / NeoForge)
        let mut effective_version_id = mc_version.to_string();
        let mut chosen_loader_version = loader_version.map(|s| s.to_string());

        match loader_norm.as_str() {
            "vanilla" => {}
            "fabric" => {
                let available = self.fabric.list_loader_versions(mc_version).await?;
                let lv = match chosen_loader_version.clone() {
                    Some(v) => v,
                    None => available
                        .iter()
                        .find(|v| v.stable)
                        .or_else(|| available.first())
                        .ok_or_else(|| {
                            LauncherError::NotFound(format!("No Fabric loader for {mc_version}"))
                        })?
                        .version
                        .clone(),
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
                let available = self.quilt.list_loader_versions(mc_version).await?;
                let lv = match chosen_loader_version.clone() {
                    Some(v) => v,
                    None => available
                        .first()
                        .ok_or_else(|| {
                            LauncherError::NotFound(format!("No Quilt loader for {mc_version}"))
                        })?
                        .version
                        .clone(),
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
                let available = self.forge.list_loader_versions(mc_version).await?;
                let lv = match chosen_loader_version.clone() {
                    Some(v) => v,
                    None => available
                        .first()
                        .ok_or_else(|| {
                            LauncherError::NotFound(format!(
                                "No Forge release found for {mc_version}"
                            ))
                        })?
                        .version
                        .clone(),
                };
                emit_stage(
                    "loader",
                    15,
                    &format!("Downloading official Forge {lv} installer..."),
                );
                let installer_url = ForgeManager::installer_url(mc_version, &lv);
                let installer_path = self
                    .paths
                    .cache
                    .join(format!("forge-{mc_version}-{lv}-installer.jar"));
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
                self.run_java_installer(
                    &installer_path,
                    mc_version,
                    base_meta.java_version.as_ref().map(|j| j.major_version),
                    app,
                )
                .await?;
                effective_version_id = self
                    .versions
                    .find_installed_loader_version_id(mc_version, "forge", Some(&lv))
                    .ok_or_else(|| {
                        LauncherError::Launch(format!(
                            "Forge installer finished but version metadata JSON for {mc_version}-{lv} was not found in versions/."
                        ))
                    })?;
                if let Ok(resolved) = self
                    .versions
                    .resolve_metadata_chain(&effective_version_id)
                    .await
                {
                    let (l_reqs, l_natives) = self.collect_library_downloads(&resolved)?;
                    download_queue.extend(l_reqs);
                    native_jars.extend(l_natives);
                }
                chosen_loader_version = Some(lv);
            }
            "neoforge" => {
                let available = self.neoforge.list_loader_versions(mc_version).await?;
                let lv = match chosen_loader_version.clone() {
                    Some(v) => v,
                    None => available
                        .first()
                        .ok_or_else(|| {
                            LauncherError::NotFound(format!(
                                "No NeoForge release found for {mc_version}"
                            ))
                        })?
                        .version
                        .clone(),
                };
                emit_stage(
                    "loader",
                    15,
                    &format!("Downloading official NeoForge {lv} installer..."),
                );
                let installer_url = NeoForgeManager::installer_url(&lv);
                let installer_path = self
                    .paths
                    .cache
                    .join(format!("neoforge-{lv}-installer.jar"));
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
                self.run_java_installer(
                    &installer_path,
                    mc_version,
                    base_meta.java_version.as_ref().map(|j| j.major_version),
                    app,
                )
                .await?;
                effective_version_id = self
                    .versions
                    .find_installed_loader_version_id(mc_version, "neoforge", Some(&lv))
                    .ok_or_else(|| {
                        LauncherError::Launch(format!(
                            "NeoForge installer finished but version metadata JSON for {lv} was not found in versions/."
                        ))
                    })?;
                if let Ok(resolved) = self
                    .versions
                    .resolve_metadata_chain(&effective_version_id)
                    .await
                {
                    let (l_reqs, l_natives) = self.collect_library_downloads(&resolved)?;
                    download_queue.extend(l_reqs);
                    native_jars.extend(l_natives);
                }
                chosen_loader_version = Some(lv);
            }
            other => {
                return Err(LauncherError::Validation(format!(
                    "Unsupported mod loader: {other}"
                )));
            }
        }

        // 5. Asset index & asset objects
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
                let dest = self
                    .paths
                    .assets
                    .join("objects")
                    .join(prefix)
                    .join(&obj.hash);
                if dest.exists() && verify_file_hash(&dest, &obj.hash).is_ok() {
                    assets_count += 1;
                    continue;
                }
                download_queue.push(DownloadRequest {
                    label: format!("Asset {}", &obj.hash[..8]),
                    url: format!(
                        "https://resources.download.minecraft.net/{prefix}/{}",
                        obj.hash
                    ),
                    dest_path: dest,
                    expected_hash: Some(obj.hash.clone()),
                });
                assets_count += 1;
            }
        }

        let mut seen_dests = HashSet::new();
        download_queue.retain(|req| {
            if !seen_dests.insert(req.dest_path.clone()) {
                return false;
            }
            if !req.dest_path.exists() {
                return true;
            }
            match &req.expected_hash {
                Some(h) => verify_file_hash(&req.dest_path, h).is_err(),
                None => false,
            }
        });
        let libraries_count = download_queue
            .iter()
            .filter(|r| !r.dest_path.starts_with(&self.paths.assets))
            .count();
        emit_stage(
            "downloading",
            35,
            &format!(
                "Downloading {} files with SHA-1 verification...",
                download_queue.len()
            ),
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

        // 6. Extract native libraries safely into version-isolated natives dir
        emit_stage("natives", 92, "Extracting native libraries safely...");
        let natives_dir = self.paths.natives.join(&effective_version_id);
        fs::create_dir_all(&natives_dir)?;
        for jar in native_jars {
            if jar.exists() {
                safe_extract_zip(&jar, &natives_dir, None)?;
            }
        }

        // 7. Record installation in SQLite
        let now = Utc::now().to_rfc3339();
        let id = format!("{effective_version_id}:{loader_norm}");
        let record = InstallationRecord {
            id: id.clone(),
            version_id: mc_version.to_string(),
            loader: loader_norm.clone(),
            loader_version: chosen_loader_version,
            install_dir: self
                .paths
                .versions
                .join(&effective_version_id)
                .to_string_lossy()
                .to_string(),
            status: "installed".into(),
            client_sha1,
            total_files: (libraries_count + assets_count) as u64,
            verified_files: (libraries_count + assets_count) as u64,
            installed_at: Some(now.clone()),
            last_verified_at: Some(now),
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

        emit_stage(
            "done",
            100,
            &format!("Installation complete for {effective_version_id}"),
        );

        Ok(InstallReport {
            installation: record,
            effective_version_id,
            libraries_verified: libraries_count,
            assets_verified: assets_count,
            message: format!("Minecraft {mc_version} ({loader}) installed and verified."),
        })
    }

    async fn run_java_installer(
        &self,
        installer_jar: &Path,
        mc_version: &str,
        meta_java_major: Option<u32>,
        app: Option<&AppHandle>,
    ) -> Result<()> {
        let compat = self.java.check_compatibility(mc_version, meta_java_major);
        let java_bin = match compat.recommended_path {
            Some(p) => p,
            None => {
                self.java
                    .install_managed_runtime(compat.required_major, &self.downloader, app)
                    .await?
                    .path
            }
        };
        // Ensure launcher_profiles.json exists (required by official Forge/NeoForge installers).
        let lp_path = self.paths.minecraft.join("launcher_profiles.json");
        if !lp_path.exists() {
            fs::write(&lp_path, r#"{"profiles":{}}"#)?;
        }
        let mut cmd = Command::new(&java_bin);
        cmd.arg("-jar")
            .arg(installer_jar)
            .arg("--installClient")
            .arg(&self.paths.minecraft);
        #[cfg(target_os = "windows")]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(0x08000000);
        }
        let status = cmd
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
                    if let Some(url) = artifact.url.as_deref().filter(|u| !u.trim().is_empty()) {
                        let dest = self.paths.libraries.join(&rel);
                        ensure_under_root(&self.paths.libraries, &dest)?;
                        requests.push(DownloadRequest {
                            label: lib.name.clone(),
                            url: url.to_string(),
                            dest_path: dest,
                            expected_hash: artifact.sha1.clone(),
                        });
                    }
                }
                if let (Some(classifiers), Some(nat_map)) = (&dls.classifiers, &lib.natives) {
                    if let Some(raw_key) = nat_map.get(os_name) {
                        let key = raw_key
                            .replace("${arch}", if mojang_arch() == "x86" { "32" } else { "64" });
                        if let Some(nat_art) = classifiers.get(&key) {
                            let rel = match &nat_art.path {
                                Some(p) => p.clone(),
                                None => format!(
                                    "{}-{key}.jar",
                                    VersionManager::maven_coord_to_path(&lib.name)?
                                ),
                            };
                            if let Some(url) =
                                nat_art.url.as_deref().filter(|u| !u.trim().is_empty())
                            {
                                let dest = self.paths.libraries.join(&rel);
                                ensure_under_root(&self.paths.libraries, &dest)?;
                                natives.push(dest.clone());
                                requests.push(DownloadRequest {
                                    label: format!("{} ({key})", lib.name),
                                    url: url.to_string(),
                                    dest_path: dest,
                                    expected_hash: nat_art.sha1.clone(),
                                });
                            }
                        }
                    }
                }
            } else if let Some(base_url) = lib.url.as_deref().filter(|u| !u.trim().is_empty()) {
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
        let meta = self.versions.resolve_metadata_chain(mc_version).await?;
        let jar_id = meta.jar.as_deref().unwrap_or(mc_version);
        let base_dir = self.paths.versions.join(jar_id);
        let mut checked = 0usize;
        let mut bad_requests = Vec::new();

        if let Some(client_dl) = meta.downloads.as_ref().and_then(|d| d.client.as_ref()) {
            let jar_path = base_dir.join(format!("{jar_id}.jar"));
            checked += 1;
            let ok = match (&client_dl.sha1, jar_path.exists()) {
                (Some(hash), true) => verify_file_hash(&jar_path, hash).is_ok(),
                (None, true) => true,
                _ => false,
            };
            if !ok {
                if let Some(url) = &client_dl.url {
                    bad_requests.push(DownloadRequest {
                        label: format!("Minecraft {jar_id} client"),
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

    /// Resolves the effective installed version ID for any loader (Vanilla, Fabric, Quilt, Forge, NeoForge).
    pub fn resolve_effective_version_id(&self, profile: &Profile) -> Result<String> {
        let loader = profile.loader.to_ascii_lowercase();
        if loader == "vanilla" {
            return Ok(profile.minecraft_version.clone());
        }
        if let Some(found) = self.versions.find_installed_loader_version_id(
            &profile.minecraft_version,
            &loader,
            profile.loader_version.as_deref(),
        ) {
            return Ok(found);
        }
        // Fallback check against recorded SQLite installation directory.
        if let Ok(records) = self.list_installations() {
            if let Some(rec) = records.into_iter().find(|r| {
                r.version_id == profile.minecraft_version
                    && r.loader == loader
                    && (profile.loader_version.is_none()
                        || r.loader_version == profile.loader_version)
            }) {
                let dir_name = Path::new(&rec.install_dir)
                    .file_name()
                    .and_then(|s| s.to_str())
                    .map(String::from);
                if let Some(id) = dir_name {
                    if self
                        .paths
                        .versions
                        .join(&id)
                        .join(format!("{id}.json"))
                        .exists()
                    {
                        return Ok(id);
                    }
                }
            }
        }
        Err(LauncherError::Launch(format!(
            "Installed {loader} metadata for Minecraft {} was not found. Please install or repair this version first.",
            profile.minecraft_version
        )))
    }

    /// Builds a complete, verified `LaunchCommandSpec` from merged version metadata.
    pub fn build_launch_command_spec(
        &self,
        profile: &Profile,
        merged_meta: &VersionMetadata,
        java_path: String,
        session: &LaunchAuthSession,
        quick_connect: Option<&str>,
    ) -> Result<LaunchCommandSpec> {
        let game_dir = PathBuf::from(&profile.game_dir);
        let effective_id = merged_meta.id.clone();
        let natives_dir = self.paths.natives.join(&effective_id);
        let jar_id = merged_meta
            .jar
            .as_deref()
            .unwrap_or(&profile.minecraft_version);
        let client_jar = self
            .paths
            .versions
            .join(jar_id)
            .join(format!("{jar_id}.jar"));
        if !client_jar.exists() {
            return Err(LauncherError::Launch(format!(
                "Client JAR for {jar_id} is missing ({}). Install or repair this version first.",
                client_jar.display()
            )));
        }

        // Deduplicated classpath preserving leaf (loader) priority over parent (vanilla).
        let mut cp_entries = Vec::new();
        let mut seen_artifacts = HashSet::new();
        for lib in &merged_meta.libraries {
            if !VersionManager::is_rule_allowed(&lib.rules, &[]) {
                continue;
            }
            let dedup_key = VersionManager::artifact_dedup_key(&lib.name);
            let rel = lib
                .downloads
                .as_ref()
                .and_then(|d| d.artifact.as_ref())
                .and_then(|a| a.path.clone())
                .or_else(|| VersionManager::maven_coord_to_path(&lib.name).ok());
            if let Some(rel_path) = rel {
                let full = self.paths.libraries.join(&rel_path);
                if full.exists() && seen_artifacts.insert(dedup_key) {
                    cp_entries.push(full.to_string_lossy().to_string());
                }
            }
        }
        cp_entries.push(client_jar.to_string_lossy().to_string());
        let classpath = cp_entries.join(classpath_separator());

        let asset_index_id = merged_meta
            .asset_index
            .as_ref()
            .map(|a| a.id.clone())
            .or_else(|| merged_meta.assets.clone())
            .unwrap_or_else(|| profile.minecraft_version.clone());

        let mut features: Vec<&str> = vec!["has_custom_resolution"];
        if let Some(qc) = quick_connect.filter(|s| !s.trim().is_empty()) {
            let _ = qc;
            features.push("is_quick_play_multiplayer");
        }

        let mut vars: HashMap<&'static str, String> = HashMap::new();
        vars.insert("auth_player_name", session.username.clone());
        vars.insert("auth_uuid", session.uuid.replace('-', ""));
        vars.insert("auth_access_token", session.access_token.clone());
        vars.insert("user_type", session.user_type.clone());
        vars.insert("version_name", effective_id.clone());
        vars.insert("game_directory", game_dir.to_string_lossy().to_string());
        vars.insert(
            "assets_root",
            self.paths.assets.to_string_lossy().to_string(),
        );
        vars.insert("assets_index_name", asset_index_id);
        vars.insert(
            "natives_directory",
            natives_dir.to_string_lossy().to_string(),
        );
        vars.insert(
            "library_directory",
            self.paths.libraries.to_string_lossy().to_string(),
        );
        vars.insert("classpath", classpath.clone());
        vars.insert("classpath_separator", classpath_separator().to_string());
        vars.insert("launcher_name", "JABAZ-Client".into());
        vars.insert("launcher_version", env!("CARGO_PKG_VERSION").to_string());
        vars.insert(
            "version_type",
            merged_meta
                .version_type
                .clone()
                .unwrap_or_else(|| "release".into()),
        );
        vars.insert("resolution_width", profile.resolution_width.to_string());
        vars.insert("resolution_height", profile.resolution_height.to_string());
        vars.insert("clientid", "jabaz-client".into());
        vars.insert(
            "auth_xuid",
            session.xuid.clone().unwrap_or_else(|| "0".into()),
        );
        if let Some(qc) = quick_connect.filter(|s| !s.trim().is_empty()) {
            vars.insert("quickPlayMultiplayer", qc.trim().to_string());
        }

        // Build JVM args
        let mut jvm_args = vec![
            format!("-Xms{}M", profile.ram_min_mb.max(512)),
            format!(
                "-Xmx{}M",
                profile.ram_max_mb.max(profile.ram_min_mb.max(512))
            ),
            "-Dminecraft.launcher.brand=JABAZ-Client".to_string(),
            format!("-Dminecraft.launcher.version={}", env!("CARGO_PKG_VERSION")),
        ];

        // Log4j2 config argument when provided and downloaded
        if let Some(log_cfg) = merged_meta.logging.as_ref().and_then(|l| l.client.as_ref()) {
            let log_xml = self.paths.assets.join("log_configs").join(&log_cfg.file.id);
            if log_xml.exists() {
                let replaced = log_cfg
                    .argument
                    .replace("${path}", &log_xml.to_string_lossy());
                jvm_args.push(replaced);
            }
        }

        // User-supplied JVM flags, or proven low-stutter G1GC FPS tuning by default
        let custom_jvm = split_shell_args(&profile.jvm_args);
        if custom_jvm.is_empty() {
            for flag in [
                "-XX:+UseG1GC",
                "-XX:+ParallelRefProcEnabled",
                "-XX:MaxGCPauseMillis=50",
                "-XX:+UnlockExperimentalVMOptions",
                "-XX:+DisableExplicitGC",
                "-XX:+AlwaysPreTouch",
                "-XX:G1NewSizePercent=30",
                "-XX:G1MaxNewSizePercent=40",
                "-XX:G1HeapRegionSize=8M",
                "-XX:G1ReservePercent=20",
                "-XX:InitiatingHeapOccupancyPercent=15",
                "-XX:G1HeapWastePercent=5",
            ] {
                jvm_args.push(flag.to_string());
            }
        } else {
            jvm_args.extend(custom_jvm);
        }

        let has_metadata_jvm_cp;
        if let Some(args_obj) = &merged_meta.arguments {
            let resolved_jvm = resolve_argument_list(&args_obj.jvm, &features, &vars);
            has_metadata_jvm_cp = resolved_jvm.iter().any(|a| a == "-cp" || a == "-classpath");
            jvm_args.extend(resolved_jvm);
        } else {
            has_metadata_jvm_cp = false;
            jvm_args.push(format!("-Djava.library.path={}", natives_dir.display()));
        }

        if !has_metadata_jvm_cp {
            jvm_args.push("-cp".into());
            jvm_args.push(classpath);
        }

        // Build Game args (modern structured arguments OR legacy minecraftArguments string)
        let mut game_args = if let Some(args_obj) = &merged_meta.arguments {
            if !args_obj.game.is_empty() {
                resolve_argument_list(&args_obj.game, &features, &vars)
            } else if let Some(legacy) = &merged_meta.minecraft_arguments {
                resolve_legacy_arguments(legacy, &vars)
            } else {
                vec![]
            }
        } else if let Some(legacy) = &merged_meta.minecraft_arguments {
            resolve_legacy_arguments(legacy, &vars)
        } else {
            vec![]
        };

        if profile.fullscreen && !game_args.iter().any(|a| a == "--fullscreen") {
            game_args.push("--fullscreen".into());
        }

        if let Some(qc) = quick_connect.filter(|s| !s.trim().is_empty()) {
            let qc_trimmed = sanitize_quick_connect(qc)?;
            if !game_args.iter().any(|a| a == "--quickPlayMultiplayer") {
                game_args.push("--quickPlayMultiplayer".into());
                game_args.push(qc_trimmed);
            }
        }

        Ok(LaunchCommandSpec {
            java_path,
            game_dir,
            effective_version_id: effective_id,
            main_class: merged_meta.main_class.clone(),
            jvm_args,
            game_args,
        })
    }

    /// Launches a Minecraft profile (Vanilla, Fabric, Quilt, Forge, NeoForge) with automatic
    /// missing-file & managed-Java provisioning, merged loader metadata, and isolated game directory.
    pub async fn launch_profile(
        &self,
        profile: &Profile,
        auth: &AuthenticationManager,
        quick_connect: Option<String>,
        app: Option<&AppHandle>,
    ) -> Result<ActiveGameSession> {
        let session = auth.resolve_launch_session().await?;

        // Auto-install missing version JSON, client JAR, or libraries if needed.
        let mut effective_id = match self.resolve_effective_version_id(profile) {
            Ok(id) => id,
            Err(_) => {
                self.install_version(
                    &profile.minecraft_version,
                    &profile.loader,
                    profile.loader_version.as_deref(),
                    app,
                )
                .await?
                .effective_version_id
            }
        };

        // For Fabric/Quilt, ensure profile JSON exists locally or fetch it.
        if profile.loader.eq_ignore_ascii_case("fabric")
            && !self
                .paths
                .versions
                .join(&effective_id)
                .join(format!("{effective_id}.json"))
                .exists()
        {
            if let Some(lv) = profile.loader_version.as_deref() {
                let meta = self
                    .fabric
                    .fetch_profile_json(&profile.minecraft_version, lv)
                    .await?;
                let dir = self.paths.versions.join(&meta.id);
                fs::create_dir_all(&dir)?;
                fs::write(
                    dir.join(format!("{}.json", meta.id)),
                    serde_json::to_string_pretty(&meta)?,
                )?;
            }
        } else if profile.loader.eq_ignore_ascii_case("quilt")
            && !self
                .paths
                .versions
                .join(&effective_id)
                .join(format!("{effective_id}.json"))
                .exists()
        {
            if let Some(lv) = profile.loader_version.as_deref() {
                let meta = self
                    .quilt
                    .fetch_profile_json(&profile.minecraft_version, lv)
                    .await?;
                let dir = self.paths.versions.join(&meta.id);
                fs::create_dir_all(&dir)?;
                fs::write(
                    dir.join(format!("{}.json", meta.id)),
                    serde_json::to_string_pretty(&meta)?,
                )?;
            }
        }

        let mut merged_meta = self.versions.resolve_metadata_chain(&effective_id).await?;
        let jar_id = merged_meta
            .jar
            .as_deref()
            .unwrap_or(&profile.minecraft_version);
        let client_jar = self
            .paths
            .versions
            .join(jar_id)
            .join(format!("{jar_id}.jar"));
        let (needed_libs, _) = self.collect_library_downloads(&merged_meta)?;
        let missing_any_file =
            !client_jar.exists() || needed_libs.iter().any(|req| !req.dest_path.exists());
        if missing_any_file {
            effective_id = self
                .install_version(
                    &profile.minecraft_version,
                    &profile.loader,
                    profile.loader_version.as_deref(),
                    app,
                )
                .await?
                .effective_version_id;
            merged_meta = self.versions.resolve_metadata_chain(&effective_id).await?;
        }

        let java_major = merged_meta.java_version.as_ref().map(|j| j.major_version);
        let java_path = match &profile.java_path {
            Some(p) if !p.trim().is_empty() => {
                let validated = JavaManager::validate_executable(p)?;
                let required =
                    JavaManager::required_java_major(&profile.minecraft_version, java_major);
                if validated.major < required {
                    return Err(LauncherError::Java(format!(
                        "Selected Java {} is too old for Minecraft {} (requires Java {}+).",
                        validated.major, profile.minecraft_version, required
                    )));
                }
                p.clone()
            }
            _ => {
                let compat = self
                    .java
                    .check_compatibility(&profile.minecraft_version, java_major);
                match compat.recommended_path {
                    Some(path) => path,
                    None => {
                        self.java
                            .install_managed_runtime(compat.required_major, &self.downloader, app)
                            .await?
                            .path
                    }
                }
            }
        };

        let spec = self.build_launch_command_spec(
            profile,
            &merged_meta,
            java_path,
            &session,
            quick_connect.as_deref(),
        )?;
        fs::create_dir_all(&spec.game_dir)?;
        let natives_dir = self.paths.natives.join(&spec.effective_version_id);
        fs::create_dir_all(&natives_dir)?;

        let mut cmd = Command::new(&spec.java_path);
        cmd.current_dir(&spec.game_dir);
        cmd.args(&spec.jvm_args);
        cmd.arg(&spec.main_class);
        cmd.args(&spec.game_args);
        cmd.stdout(Stdio::piped()).stderr(Stdio::piped());
        #[cfg(target_os = "windows")]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(0x08000000);
        }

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
            version_id: spec.effective_version_id.clone(),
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

        let _ = &self.client;
        Ok(active)
    }
}

/// Evaluates Mojang structured argument entries (string or `{ rules, value }`) and performs variable substitution.
pub fn resolve_argument_list(
    entries: &[serde_json::Value],
    enabled_features: &[&str],
    vars: &HashMap<&str, String>,
) -> Vec<String> {
    let mut out = Vec::new();
    for entry in entries {
        if let Some(s) = entry.as_str() {
            out.push(substitute_vars(s, vars));
        } else if let Some(obj) = entry.as_object() {
            let rules: Vec<crate::modules::version_manager::Rule> = obj
                .get("rules")
                .and_then(|r| serde_json::from_value(r.clone()).ok())
                .unwrap_or_default();
            if !VersionManager::is_rule_allowed(&rules, enabled_features) {
                continue;
            }
            if let Some(val) = obj.get("value") {
                if let Some(s) = val.as_str() {
                    out.push(substitute_vars(s, vars));
                } else if let Some(arr) = val.as_array() {
                    for item in arr {
                        if let Some(s) = item.as_str() {
                            out.push(substitute_vars(s, vars));
                        }
                    }
                }
            }
        }
    }
    out
}

/// Parses pre-1.13 legacy `minecraftArguments` string with variable substitution.
pub fn resolve_legacy_arguments(raw: &str, vars: &HashMap<&str, String>) -> Vec<String> {
    raw.split_whitespace()
        .map(|tok| substitute_vars(tok, vars))
        .collect()
}

pub fn substitute_vars(template: &str, vars: &HashMap<&str, String>) -> String {
    let mut result = template.to_string();
    for (k, v) in vars {
        let needle = format!("${{{k}}}");
        if result.contains(&needle) {
            result = result.replace(&needle, v);
        }
    }
    result
}

fn sanitize_quick_connect(raw: &str) -> Result<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err(LauncherError::Validation(
            "Server address cannot be empty".into(),
        ));
    }
    if trimmed
        .chars()
        .any(|c| c.is_whitespace() || c == '\0' || c == ';')
    {
        return Err(LauncherError::Security(
            "Invalid characters in quick-connect server address".into(),
        ));
    }
    Ok(trimmed.to_string())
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

const HIGH_FPS_OPTIONS: &[(&str, &str)] = &[
    ("enableVsync", "false"),
    ("maxFps", "260"),
    ("renderDistance", "8"),
    ("simulationDistance", "6"),
    ("biomeBlendRadius", "1"),
    ("graphicsMode", "0"),
    ("renderClouds", "\"fast\""),
    ("entityShadows", "false"),
    ("particles", "1"),
    ("mipmapLevels", "2"),
];

/// Seeds high-FPS default video settings into `<game_dir>/options.txt` ONLY if `options.txt`
/// does not exist yet so fresh profiles start with VSync OFF and uncapped frame rates.
pub fn seed_high_fps_options(game_dir: &Path) {
    let opts_path = game_dir.join("options.txt");
    if opts_path.exists() {
        return;
    }
    let _ = apply_max_fps_options(game_dir);
}

/// Applies competitive high-FPS video defaults into `<game_dir>/options.txt` while preserving
/// keybinds, audio settings, and enabled resource packs.
pub fn apply_max_fps_options(game_dir: &Path) -> Result<PathBuf> {
    fs::create_dir_all(game_dir)?;
    let opts_path = game_dir.join("options.txt");
    let existing = if opts_path.exists() {
        fs::read_to_string(&opts_path).unwrap_or_default()
    } else {
        String::new()
    };

    let mut lines: Vec<String> = existing.lines().map(String::from).collect();
    for (key, val) in HIGH_FPS_OPTIONS {
        let prefix = format!("{key}:");
        if let Some(existing_line) = lines.iter_mut().find(|l| l.starts_with(&prefix)) {
            *existing_line = format!("{key}:{val}");
        } else {
            lines.push(format!("{key}:{val}"));
        }
    }

    let mut out = lines.join("\n");
    if !out.ends_with('\n') {
        out.push('\n');
    }
    fs::write(&opts_path, out)?;
    Ok(opts_path)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::modules::version_manager::{JavaVersionRef, LibraryEntry, VersionArguments};
    use tempfile::tempdir;

    fn test_manager(root: &Path) -> (MinecraftManager, LauncherPaths) {
        let paths = LauncherPaths::from_root(root.to_path_buf()).unwrap();
        let db = Database::open(&paths.database).unwrap();
        let client = Client::new();
        let dl = DownloadEngine::new(client.clone(), db.clone(), 2);
        let versions = VersionManager::new(
            client.clone(),
            db.clone(),
            paths.versions.clone(),
            paths.cache.clone(),
        );
        let fabric = FabricManager::new(client.clone());
        let quilt = QuiltManager::new(client.clone());
        let forge = ForgeManager::new(client.clone());
        let neoforge = NeoForgeManager::new(client.clone());
        let java = JavaManager::new(client.clone(), paths.runtimes.clone());
        (
            MinecraftManager::new(
                client,
                db,
                paths.clone(),
                versions,
                fabric,
                quilt,
                forge,
                neoforge,
                java,
                dl,
            ),
            paths,
        )
    }

    #[test]
    fn substitutes_modern_and_legacy_arguments_with_rules() {
        let mut vars = HashMap::new();
        vars.insert("auth_player_name", "JabazPlayer".into());
        vars.insert("auth_uuid", "1234".into());
        vars.insert("auth_access_token", "tok".into());
        vars.insert("auth_xuid", "9999".into());
        vars.insert("clientid", "cid".into());
        vars.insert("classpath_separator", ":".into());
        vars.insert("library_directory", "/libs".into());

        let entries = vec![
            serde_json::json!("--username"),
            serde_json::json!("${auth_player_name}"),
            serde_json::json!({
                "rules": [{ "action": "allow", "features": { "has_custom_resolution": true } }],
                "value": ["--xuid", "${auth_xuid}", "--clientId", "${clientid}"]
            }),
            serde_json::json!({
                "rules": [{ "action": "allow", "features": { "is_demo_user": true } }],
                "value": "--demo"
            }),
        ];
        let resolved = resolve_argument_list(&entries, &["has_custom_resolution"], &vars);
        assert_eq!(
            resolved,
            vec![
                "--username",
                "JabazPlayer",
                "--xuid",
                "9999",
                "--clientId",
                "cid"
            ]
        );

        let legacy =
            resolve_legacy_arguments("--username ${auth_player_name} --uuid ${auth_uuid}", &vars);
        assert_eq!(legacy, vec!["--username", "JabazPlayer", "--uuid", "1234"]);
    }

    #[test]
    fn builds_forge_launch_spec_with_library_directory_and_deduped_classpath() {
        let dir = tempdir().unwrap();
        let (mgr, paths) = test_manager(dir.path());

        let ver_dir = paths.versions.join("1.21.1");
        fs::create_dir_all(&ver_dir).unwrap();
        fs::write(ver_dir.join("1.21.1.jar"), b"fake-client").unwrap();

        let asm_old = paths.libraries.join("org/ow2/asm/asm/9.6/asm-9.6.jar");
        let asm_new = paths.libraries.join("org/ow2/asm/asm/9.7/asm-9.7.jar");
        fs::create_dir_all(asm_old.parent().unwrap()).unwrap();
        fs::create_dir_all(asm_new.parent().unwrap()).unwrap();
        fs::write(&asm_old, b"old").unwrap();
        fs::write(&asm_new, b"new").unwrap();

        let merged = VersionMetadata {
            id: "1.21.1-forge-52.0.1".into(),
            version_type: Some("release".into()),
            main_class: "cpw.mods.bootstraplauncher.BootstrapLauncher".into(),
            inherits_from: Some("1.21.1".into()),
            jar: Some("1.21.1".into()),
            asset_index: None,
            assets: Some("17".into()),
            downloads: None,
            java_version: Some(JavaVersionRef {
                component: None,
                major_version: 21,
            }),
            libraries: vec![
                LibraryEntry {
                    name: "org.ow2.asm:asm:9.7".into(),
                    downloads: None,
                    url: None,
                    rules: vec![],
                    natives: None,
                    extract: None,
                },
                LibraryEntry {
                    name: "org.ow2.asm:asm:9.6".into(),
                    downloads: None,
                    url: None,
                    rules: vec![],
                    natives: None,
                    extract: None,
                },
            ],
            arguments: Some(VersionArguments {
                jvm: vec![
                    serde_json::json!("-DlibraryDirectory=${library_directory}"),
                    serde_json::json!("-Djava.library.path=${natives_directory}"),
                ],
                game: vec![
                    serde_json::json!("--launchTarget"),
                    serde_json::json!("forgeclient"),
                    serde_json::json!("--username"),
                    serde_json::json!("${auth_player_name}"),
                ],
            }),
            minecraft_arguments: None,
            logging: None,
        };

        let profile = Profile {
            id: "p1".into(),
            name: "Forge Test".into(),
            icon: "cube".into(),
            minecraft_version: "1.21.1".into(),
            loader: "forge".into(),
            loader_version: Some("52.0.1".into()),
            java_path: None,
            ram_min_mb: 2048,
            ram_max_mb: 4096,
            resolution_width: 1280,
            resolution_height: 720,
            fullscreen: false,
            jvm_args: String::new(),
            game_dir: paths.instances.join("p1").to_string_lossy().to_string(),
            is_default: true,
            performance_preset: "balanced".into(),
            notes: String::new(),
            last_played_at: None,
            play_time_seconds: 0,
            created_at: String::new(),
            updated_at: String::new(),
        };
        let session = LaunchAuthSession {
            username: "Tester".into(),
            uuid: "uuid-1".into(),
            access_token: "token-1".into(),
            xuid: Some("xuid-1".into()),
            user_type: "msa".into(),
        };

        let spec = mgr
            .build_launch_command_spec(&profile, &merged, "/usr/bin/java".into(), &session, None)
            .unwrap();
        assert_eq!(
            spec.main_class,
            "cpw.mods.bootstraplauncher.BootstrapLauncher"
        );
        assert!(spec
            .jvm_args
            .iter()
            .any(|a| a.contains(&paths.libraries.to_string_lossy().to_string())));
        let cp_idx = spec.jvm_args.iter().position(|a| a == "-cp").unwrap();
        let cp_val = &spec.jvm_args[cp_idx + 1];
        assert!(cp_val.contains("asm-9.7.jar"));
        assert!(!cp_val.contains("asm-9.6.jar"));
        assert!(spec.game_args.contains(&"forgeclient".to_string()));
        assert!(spec.game_args.contains(&"Tester".to_string()));
    }
}
