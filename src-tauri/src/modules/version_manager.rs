use crate::error::{LauncherError, Result};
use crate::modules::database::Database;
use crate::modules::launcher_core::{mojang_arch, mojang_os_name};
use chrono::Utc;
use regex::Regex;
use reqwest::Client;
use rusqlite::params;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};

pub const MOJANG_MANIFEST_URL: &str =
    "https://piston-meta.mojang.com/mc/game/version_manifest_v2.json";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VersionSummary {
    pub id: String,
    #[serde(rename = "type")]
    pub version_type: String,
    pub url: String,
    pub sha1: Option<String>,
    #[serde(rename = "releaseTime")]
    pub release_time: String,
    pub installed: bool,
    pub java_major: Option<u32>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct MojangManifest {
    pub latest: LatestVersions,
    pub versions: Vec<ManifestVersionEntry>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LatestVersions {
    pub release: String,
    pub snapshot: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct ManifestVersionEntry {
    pub id: String,
    #[serde(rename = "type")]
    pub version_type: String,
    pub url: String,
    pub sha1: Option<String>,
    #[serde(rename = "releaseTime")]
    pub release_time: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VersionMetadata {
    pub id: String,
    #[serde(rename = "type")]
    pub version_type: Option<String>,
    #[serde(rename = "mainClass")]
    pub main_class: String,
    #[serde(rename = "inheritsFrom")]
    pub inherits_from: Option<String>,
    pub jar: Option<String>,
    #[serde(rename = "assetIndex")]
    pub asset_index: Option<AssetIndexRef>,
    pub assets: Option<String>,
    pub downloads: Option<VersionDownloads>,
    #[serde(rename = "javaVersion")]
    pub java_version: Option<JavaVersionRef>,
    #[serde(default)]
    pub libraries: Vec<LibraryEntry>,
    pub arguments: Option<VersionArguments>,
    #[serde(rename = "minecraftArguments")]
    pub minecraft_arguments: Option<String>,
    pub logging: Option<VersionLogging>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VersionLogging {
    pub client: Option<ClientLoggingConfig>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ClientLoggingConfig {
    pub argument: String,
    pub file: LoggingFileRef,
    #[serde(rename = "type")]
    pub log_type: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LoggingFileRef {
    pub id: String,
    pub sha1: String,
    pub size: Option<u64>,
    pub url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AssetIndexRef {
    pub id: String,
    pub sha1: String,
    pub size: u64,
    #[serde(rename = "totalSize")]
    pub total_size: Option<u64>,
    pub url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VersionDownloads {
    pub client: Option<DownloadArtifact>,
    pub server: Option<DownloadArtifact>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DownloadArtifact {
    pub path: Option<String>,
    pub sha1: Option<String>,
    pub size: Option<u64>,
    pub url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct JavaVersionRef {
    pub component: Option<String>,
    #[serde(rename = "majorVersion")]
    pub major_version: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LibraryEntry {
    pub name: String,
    pub downloads: Option<LibraryDownloads>,
    pub url: Option<String>,
    #[serde(default)]
    pub rules: Vec<Rule>,
    pub natives: Option<HashMap<String, String>>,
    pub extract: Option<ExtractRule>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ExtractRule {
    #[serde(default)]
    pub exclude: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LibraryDownloads {
    pub artifact: Option<DownloadArtifact>,
    pub classifiers: Option<HashMap<String, DownloadArtifact>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Rule {
    pub action: String,
    pub os: Option<OsRule>,
    pub features: Option<HashMap<String, bool>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OsRule {
    pub name: Option<String>,
    pub arch: Option<String>,
    pub version: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct VersionArguments {
    #[serde(default)]
    pub game: Vec<serde_json::Value>,
    #[serde(default)]
    pub jvm: Vec<serde_json::Value>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VersionCatalog {
    pub latest: LatestVersions,
    pub versions: Vec<VersionSummary>,
}

/// Fetches official Mojang version manifests, caches version metadata in SQLite and on disk,
/// merges `inheritsFrom` chains (Vanilla, Fabric, Quilt, Forge, NeoForge), and evaluates rules.
#[derive(Clone)]
pub struct VersionManager {
    client: Client,
    db: Database,
    versions_dir: PathBuf,
    cache_dir: PathBuf,
}

impl VersionManager {
    pub fn new(client: Client, db: Database, versions_dir: PathBuf, cache_dir: PathBuf) -> Self {
        Self {
            client,
            db,
            versions_dir,
            cache_dir,
        }
    }

    pub async fn fetch_manifest(&self, force_refresh: bool) -> Result<VersionCatalog> {
        let cached = self.load_cached_versions()?;
        if !force_refresh && !cached.is_empty() {
            let latest = self
                .load_latest_from_settings()
                .unwrap_or_else(|| LatestVersions {
                    release: cached
                        .iter()
                        .find(|v| v.version_type == "release")
                        .map(|v| v.id.clone())
                        .unwrap_or_default(),
                    snapshot: cached
                        .iter()
                        .find(|v| v.version_type == "snapshot")
                        .map(|v| v.id.clone())
                        .unwrap_or_default(),
                });
            return Ok(VersionCatalog {
                latest,
                versions: cached,
            });
        }

        let resp = self.client.get(MOJANG_MANIFEST_URL).send().await?;
        if !resp.status().is_success() {
            return Err(LauncherError::Api {
                status: resp.status().as_u16(),
                message: "Failed to fetch official Minecraft version manifest".into(),
            });
        }
        let manifest: MojangManifest = resp.json().await?;
        let now = Utc::now().to_rfc3339();

        self.db.with_conn_mut(|conn| {
            let tx = conn.transaction()?;
            for v in &manifest.versions {
                let installed = self
                    .versions_dir
                    .join(&v.id)
                    .join(format!("{}.jar", v.id))
                    .exists();
                tx.execute(
                    "INSERT INTO versions (id, version_type, url, sha1, release_time, installed, cached_at)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
                     ON CONFLICT(id) DO UPDATE SET
                        version_type = excluded.version_type,
                        url = excluded.url,
                        sha1 = excluded.sha1,
                        release_time = excluded.release_time,
                        installed = excluded.installed,
                        cached_at = excluded.cached_at",
                    params![
                        v.id,
                        v.version_type,
                        v.url,
                        v.sha1,
                        v.release_time,
                        if installed { 1 } else { 0 },
                        now
                    ],
                )?;
            }
            tx.execute(
                "INSERT INTO settings (key, value, updated_at) VALUES ('latest_mc_versions', ?1, ?2)
                 ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
                params![serde_json::to_string(&manifest.latest)?, now],
            )?;
            tx.commit()?;
            Ok(())
        })?;

        let versions = self.load_cached_versions()?;
        Ok(VersionCatalog {
            latest: manifest.latest,
            versions,
        })
    }

    pub fn load_cached_versions(&self) -> Result<Vec<VersionSummary>> {
        self.db.with_conn(|conn| {
            let mut stmt = conn.prepare(
                "SELECT id, version_type, url, sha1, release_time, installed, java_major
                 FROM versions ORDER BY release_time DESC",
            )?;
            let rows = stmt
                .query_map([], |r| {
                    let id: String = r.get(0)?;
                    let installed = r.get::<_, i64>(5)? != 0
                        || self
                            .versions_dir
                            .join(&id)
                            .join(format!("{id}.jar"))
                            .exists();
                    Ok(VersionSummary {
                        id,
                        version_type: r.get(1)?,
                        url: r.get(2)?,
                        sha1: r.get(3)?,
                        release_time: r.get(4)?,
                        installed,
                        java_major: r.get::<_, Option<i64>>(6)?.map(|v| v as u32),
                    })
                })?
                .collect::<std::result::Result<Vec<_>, _>>()?;
            Ok(rows)
        })
    }

    fn load_latest_from_settings(&self) -> Option<LatestVersions> {
        self.db
            .with_conn(|conn| {
                let raw: String = conn.query_row(
                    "SELECT value FROM settings WHERE key = 'latest_mc_versions'",
                    [],
                    |r| r.get(0),
                )?;
                Ok(raw)
            })
            .ok()
            .and_then(|s| serde_json::from_str(&s).ok())
    }

    /// Reads an already-installed version JSON from disk without hitting the network.
    pub fn load_local_version_metadata(&self, version_id: &str) -> Result<Option<VersionMetadata>> {
        let local_path = self
            .versions_dir
            .join(version_id)
            .join(format!("{version_id}.json"));
        if local_path.exists() {
            let raw = fs::read_to_string(&local_path)?;
            let meta: VersionMetadata = serde_json::from_str(&raw)?;
            return Ok(Some(meta));
        }
        Ok(None)
    }

    /// Fetches and caches the full official version JSON for a specific Minecraft version.
    pub async fn fetch_version_metadata(&self, version_id: &str) -> Result<VersionMetadata> {
        if let Some(meta) = self.load_local_version_metadata(version_id)? {
            return Ok(meta);
        }
        let cache_path = self.cache_dir.join(format!("version_{version_id}.json"));
        if cache_path.exists() {
            let raw = fs::read_to_string(&cache_path)?;
            if let Ok(meta) = serde_json::from_str::<VersionMetadata>(&raw) {
                return Ok(meta);
            }
        }

        let catalog = self.fetch_manifest(false).await?;
        let entry = catalog
            .versions
            .into_iter()
            .find(|v| v.id == version_id)
            .ok_or_else(|| {
                LauncherError::NotFound(format!(
                    "Minecraft version '{version_id}' not found in official manifest"
                ))
            })?;

        let resp = self.client.get(&entry.url).send().await?;
        if !resp.status().is_success() {
            return Err(LauncherError::Api {
                status: resp.status().as_u16(),
                message: format!("Failed to fetch metadata for Minecraft {version_id}"),
            });
        }
        let raw = resp.text().await?;
        let meta: VersionMetadata = serde_json::from_str(&raw)?;

        fs::create_dir_all(&self.cache_dir)?;
        fs::write(&cache_path, &raw)?;
        if let Some(jv) = &meta.java_version {
            let _ = self.db.with_conn(|conn| {
                conn.execute(
                    "UPDATE versions SET java_major = ?1 WHERE id = ?2",
                    params![jv.major_version as i64, version_id],
                )?;
                Ok(())
            });
        }
        Ok(meta)
    }

    /// Resolves a version JSON and all of its `inheritsFrom` parents from disk or Mojang manifest,
    /// returning the fully merged metadata (with cycle protection).
    pub async fn resolve_metadata_chain(&self, version_id: &str) -> Result<VersionMetadata> {
        let mut chain: Vec<VersionMetadata> = Vec::new();
        let mut visited: HashSet<String> = HashSet::new();
        let mut current_id = version_id.to_string();

        loop {
            if !visited.insert(current_id.clone()) {
                return Err(LauncherError::Validation(format!(
                    "Circular inheritsFrom detected while resolving version '{current_id}'"
                )));
            }
            let meta = self.fetch_version_metadata(&current_id).await?;
            let next = meta.inherits_from.clone();
            chain.push(meta);
            match next {
                Some(parent_id) if !parent_id.trim().is_empty() => current_id = parent_id,
                _ => break,
            }
        }
        // `chain` is ordered [leaf, ..., root]. Merge from root upward so leaf overrides win cleanly.
        merge_metadata_chain(&chain)
    }

    /// Scans `versions_dir` to find an installer-generated Forge/NeoForge/Fabric/Quilt JSON
    /// when the exact ID varies across installer releases.
    pub fn find_installed_loader_version_id(
        &self,
        mc_version: &str,
        loader: &str,
        loader_version: Option<&str>,
    ) -> Option<String> {
        let candidates = match (loader.to_ascii_lowercase().as_str(), loader_version) {
            ("vanilla", _) => vec![mc_version.to_string()],
            ("fabric", Some(lv)) => vec![format!("fabric-loader-{lv}-{mc_version}")],
            ("quilt", Some(lv)) => vec![format!("quilt-loader-{lv}-{mc_version}")],
            ("forge", Some(lv)) => vec![
                format!("{mc_version}-forge-{lv}"),
                format!("{mc_version}-Forge{lv}"),
                format!("{mc_version}-forge{mc_version}-{lv}"),
            ],
            ("neoforge", Some(lv)) => vec![
                format!("neoforge-{lv}"),
                format!("{mc_version}-neoforge-{lv}"),
            ],
            _ => vec![],
        };

        for id in candidates {
            if self
                .versions_dir
                .join(&id)
                .join(format!("{id}.json"))
                .exists()
            {
                return Some(id);
            }
        }

        // Fallback directory scan matching loader & version substring in installed version JSONs.
        find_matching_version_dir(&self.versions_dir, mc_version, loader, loader_version)
    }

    pub fn is_rule_allowed(rules: &[Rule], enabled_features: &[&str]) -> bool {
        if rules.is_empty() {
            return true;
        }
        let os_name = mojang_os_name();
        let arch = mojang_arch();
        let os_ver = sysinfo::System::os_version().unwrap_or_default();
        let mut allowed = false;

        for rule in rules {
            let os_match = match &rule.os {
                None => true,
                Some(os_rule) => {
                    let name_ok = os_rule
                        .name
                        .as_deref()
                        .map(|n| n == os_name)
                        .unwrap_or(true);
                    let arch_ok = os_rule
                        .arch
                        .as_deref()
                        .map(|a| normalize_arch(a) == normalize_arch(arch))
                        .unwrap_or(true);
                    let ver_ok = os_rule
                        .version
                        .as_deref()
                        .and_then(|pat| Regex::new(pat).ok())
                        .map(|re| re.is_match(&os_ver))
                        .unwrap_or(true);
                    name_ok && arch_ok && ver_ok
                }
            };
            let feat_match = match &rule.features {
                None => true,
                Some(feats) => feats
                    .iter()
                    .all(|(k, v)| enabled_features.contains(&k.as_str()) == *v),
            };
            if os_match && feat_match {
                allowed = rule.action == "allow";
            }
        }
        allowed
    }

    /// Converts Maven coordinates (`group:artifact:version[:classifier][@ext]`) to relative repository path.
    pub fn maven_coord_to_path(coord: &str) -> Result<String> {
        let (base_coord, ext) = match coord.split_once('@') {
            Some((b, e)) => (b, e),
            None => (coord, "jar"),
        };
        let parts: Vec<&str> = base_coord.split(':').collect();
        if parts.len() < 3 {
            return Err(LauncherError::Validation(format!(
                "Invalid Maven coordinate: {coord}"
            )));
        }
        let group_path = parts[0].replace('.', "/");
        let artifact = parts[1];
        let version = parts[2];
        let classifier = parts.get(3).copied();
        let filename = match classifier {
            Some(cls) => format!("{artifact}-{version}-{cls}.{ext}"),
            None => format!("{artifact}-{version}.{ext}"),
        };
        Ok(format!("{group_path}/{artifact}/{version}/{filename}"))
    }

    /// Computes deduplication key `group:artifact[:classifier]` so loader libraries cleanly override
    /// older vanilla versions instead of putting duplicate JARs on the classpath.
    pub fn artifact_dedup_key(coord: &str) -> String {
        let base = coord.split_once('@').map(|(b, _)| b).unwrap_or(coord);
        let parts: Vec<&str> = base.split(':').collect();
        if parts.len() >= 4 {
            format!("{}:{}:{}", parts[0], parts[1], parts[3])
        } else if parts.len() >= 2 {
            format!("{}:{}", parts[0], parts[1])
        } else {
            coord.to_string()
        }
    }
}

fn normalize_arch(raw: &str) -> &str {
    match raw.to_ascii_lowercase().as_str() {
        "amd64" | "x64" | "x86_64" => "x86_64",
        "aarch64" | "arm64" => "arm64",
        "i386" | "i686" | "x86" | "32" => "x86",
        _ => raw,
    }
}

fn find_matching_version_dir(
    versions_dir: &Path,
    mc_version: &str,
    loader: &str,
    loader_version: Option<&str>,
) -> Option<String> {
    let entries = fs::read_dir(versions_dir).ok()?;
    let loader_lower = loader.to_ascii_lowercase();
    for entry in entries.flatten() {
        let p = entry.path();
        if !p.is_dir() {
            continue;
        }
        let Some(name) = entry.file_name().to_str().map(String::from) else {
            continue;
        };
        let lower = name.to_ascii_lowercase();
        let json_path = p.join(format!("{name}.json"));
        if !json_path.exists() {
            continue;
        }
        let matches_loader = lower.contains(&loader_lower);
        let matches_lv = loader_version
            .map(|lv| lower.contains(&lv.to_ascii_lowercase()))
            .unwrap_or(true);
        let matches_mc = lower.contains(&mc_version.to_ascii_lowercase())
            || fs::read_to_string(&json_path)
                .ok()
                .and_then(|raw| serde_json::from_str::<VersionMetadata>(&raw).ok())
                .and_then(|m| m.inherits_from)
                .map(|inf| inf == mc_version)
                .unwrap_or(false);
        if matches_loader && matches_lv && matches_mc {
            return Some(name);
        }
    }
    None
}

/// Merges a chain ordered `[leaf, ..., root]` so leaf fields override root while combining
/// libraries (leaf first so overrides take precedence) and appending structured arguments.
pub fn merge_metadata_chain(chain: &[VersionMetadata]) -> Result<VersionMetadata> {
    if chain.is_empty() {
        return Err(LauncherError::Validation(
            "Cannot merge empty version metadata chain".into(),
        ));
    }
    let mut iter = chain.iter().rev(); // start at root (vanilla)
    let root = iter.next().unwrap();
    let mut merged = root.clone();
    let mut merged_libs = Vec::new();
    let mut seen_keys = HashSet::new();

    // Add leaf libraries first so loader overrides (e.g. ASM, Guava, Log4j) win deduplication.
    for meta in chain.iter() {
        for lib in &meta.libraries {
            let key = VersionManager::artifact_dedup_key(&lib.name);
            // Keep libraries that have classifiers/natives separately from plain jars.
            let final_key = if lib.natives.is_some() {
                format!("{key}#natives")
            } else {
                key
            };
            if seen_keys.insert(final_key) {
                merged_libs.push(lib.clone());
            }
        }
    }
    merged.libraries = merged_libs;

    // Apply overrides upward from parent -> child.
    let mut merged_game_args = root
        .arguments
        .as_ref()
        .map(|a| a.game.clone())
        .unwrap_or_default();
    let mut merged_jvm_args = root
        .arguments
        .as_ref()
        .map(|a| a.jvm.clone())
        .unwrap_or_default();

    for child in iter {
        merged.id = child.id.clone();
        merged.main_class = child.main_class.clone();
        merged.inherits_from = child.inherits_from.clone();
        if child.jar.is_some() {
            merged.jar = child.jar.clone();
        }
        if child.version_type.is_some() {
            merged.version_type = child.version_type.clone();
        }
        if child.asset_index.is_some() {
            merged.asset_index = child.asset_index.clone();
        }
        if child.assets.is_some() {
            merged.assets = child.assets.clone();
        }
        if child.downloads.is_some() {
            merged.downloads = child.downloads.clone();
        }
        if child.java_version.is_some() {
            merged.java_version = child.java_version.clone();
        }
        if child.minecraft_arguments.is_some() {
            merged.minecraft_arguments = child.minecraft_arguments.clone();
        }
        if child.logging.is_some() {
            merged.logging = child.logging.clone();
        }
        if let Some(args) = &child.arguments {
            merged_game_args.extend(args.game.clone());
            merged_jvm_args.extend(args.jvm.clone());
        }
    }

    // Preserve root client JAR id if child inherits from vanilla without its own jar download.
    if merged.jar.is_none() {
        merged.jar = Some(root.jar.clone().unwrap_or_else(|| root.id.clone()));
    }

    if !merged_game_args.is_empty() || !merged_jvm_args.is_empty() {
        merged.arguments = Some(VersionArguments {
            game: merged_game_args,
            jvm: merged_jvm_args,
        });
    }

    Ok(merged)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn minimal_meta(id: &str, main_class: &str) -> VersionMetadata {
        VersionMetadata {
            id: id.into(),
            version_type: Some("release".into()),
            main_class: main_class.into(),
            inherits_from: None,
            jar: None,
            asset_index: None,
            assets: None,
            downloads: None,
            java_version: Some(JavaVersionRef {
                component: Some("java-runtime-delta".into()),
                major_version: 21,
            }),
            libraries: vec![],
            arguments: None,
            minecraft_arguments: None,
            logging: None,
        }
    }

    #[test]
    fn converts_maven_coordinates_and_rules() {
        assert_eq!(
            VersionManager::maven_coord_to_path("org.lwjgl:lwjgl:3.3.3").unwrap(),
            "org/lwjgl/lwjgl/3.3.3/lwjgl-3.3.3.jar"
        );
        assert_eq!(
            VersionManager::maven_coord_to_path("net.fabricmc:fabric-loader:0.16.9").unwrap(),
            "net/fabricmc/fabric-loader/0.16.9/fabric-loader-0.16.9.jar"
        );
        assert_eq!(
            VersionManager::artifact_dedup_key("org.ow2.asm:asm:9.7"),
            "org.ow2.asm:asm"
        );
        let rules = vec![Rule {
            action: "allow".into(),
            os: Some(OsRule {
                name: Some("nonexistent_os".into()),
                arch: None,
                version: None,
            }),
            features: None,
        }];
        assert!(!VersionManager::is_rule_allowed(&rules, &[]));
    }

    #[test]
    fn merges_forge_neoforge_fabric_and_quilt_inheritance_chains() {
        let mut vanilla = minimal_meta("1.21.1", "net.minecraft.client.main.Main");
        vanilla.libraries.push(LibraryEntry {
            name: "org.ow2.asm:asm:9.6".into(),
            downloads: None,
            url: None,
            rules: vec![],
            natives: None,
            extract: None,
        });
        vanilla.arguments = Some(VersionArguments {
            game: vec![
                serde_json::json!("--username"),
                serde_json::json!("${auth_player_name}"),
            ],
            jvm: vec![serde_json::json!(
                "-Djava.library.path=${natives_directory}"
            )],
        });

        let mut forge = minimal_meta(
            "1.21.1-forge-52.0.1",
            "cpw.mods.bootstraplauncher.BootstrapLauncher",
        );
        forge.inherits_from = Some("1.21.1".into());
        forge.libraries.push(LibraryEntry {
            name: "org.ow2.asm:asm:9.7".into(),
            downloads: None,
            url: None,
            rules: vec![],
            natives: None,
            extract: None,
        });
        forge.arguments = Some(VersionArguments {
            game: vec![
                serde_json::json!("--launchTarget"),
                serde_json::json!("forgeclient"),
            ],
            jvm: vec![serde_json::json!("-DlibraryDirectory=${library_directory}")],
        });

        let merged = merge_metadata_chain(&[forge, vanilla.clone()]).unwrap();
        assert_eq!(
            merged.main_class,
            "cpw.mods.bootstraplauncher.BootstrapLauncher"
        );
        assert_eq!(merged.jar.as_deref(), Some("1.21.1"));
        assert_eq!(merged.libraries.len(), 1);
        assert_eq!(merged.libraries[0].name, "org.ow2.asm:asm:9.7");
        let args = merged.arguments.unwrap();
        assert_eq!(args.game.len(), 4);
        assert_eq!(args.jvm.len(), 2);

        // NeoForge
        let mut neoforge = minimal_meta(
            "neoforge-21.1.72",
            "cpw.mods.bootstraplauncher.BootstrapLauncher",
        );
        neoforge.inherits_from = Some("1.21.1".into());
        neoforge.arguments = Some(VersionArguments {
            game: vec![
                serde_json::json!("--fml.neoForgeVersion"),
                serde_json::json!("21.1.72"),
            ],
            jvm: vec![],
        });
        let nf_merged = merge_metadata_chain(&[neoforge, vanilla.clone()]).unwrap();
        assert_eq!(nf_merged.id, "neoforge-21.1.72");
        assert_eq!(nf_merged.jar.as_deref(), Some("1.21.1"));

        // Fabric & Quilt
        let mut fabric = minimal_meta(
            "fabric-loader-0.16.9-1.21.1",
            "net.fabricmc.loader.impl.launch.knot.KnotClient",
        );
        fabric.inherits_from = Some("1.21.1".into());
        let fab_merged = merge_metadata_chain(&[fabric, vanilla.clone()]).unwrap();
        assert_eq!(
            fab_merged.main_class,
            "net.fabricmc.loader.impl.launch.knot.KnotClient"
        );

        let mut quilt = minimal_meta(
            "quilt-loader-0.27.0-1.21.1",
            "org.quiltmc.loader.impl.launch.knot.KnotClient",
        );
        quilt.inherits_from = Some("1.21.1".into());
        let q_merged = merge_metadata_chain(&[quilt, vanilla]).unwrap();
        assert_eq!(
            q_merged.main_class,
            "org.quiltmc.loader.impl.launch.knot.KnotClient"
        );
    }
}
