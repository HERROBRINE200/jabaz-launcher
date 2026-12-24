use crate::error::{LauncherError, Result};
use crate::modules::database::Database;
use crate::modules::launcher_core::{mojang_arch, mojang_os_name};
use chrono::Utc;
use reqwest::Client;
use rusqlite::params;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::path::PathBuf;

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
    pub version_type: String,
    #[serde(rename = "mainClass")]
    pub main_class: String,
    #[serde(rename = "inheritsFrom")]
    pub inherits_from: Option<String>,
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
}

#[derive(Debug, Clone, Serialize, Deserialize)]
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
/// and evaluates official launch rules for libraries and arguments.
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
            let latest = self.load_latest_from_settings().unwrap_or_else(|| LatestVersions {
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

    /// Fetches and caches the full official version JSON for a specific Minecraft version.
    pub async fn fetch_version_metadata(&self, version_id: &str) -> Result<VersionMetadata> {
        let local_path = self.versions_dir.join(version_id).join(format!("{version_id}.json"));
        let cache_path = self.cache_dir.join(format!("version_{version_id}.json"));

        if local_path.exists() {
            let raw = fs::read_to_string(&local_path)?;
            if let Ok(meta) = serde_json::from_str::<VersionMetadata>(&raw) {
                return Ok(meta);
            }
        }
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
            .ok_or_else(|| LauncherError::NotFound(format!("Minecraft version '{version_id}' not found in official manifest")))?;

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

    pub fn is_rule_allowed(rules: &[Rule], enabled_features: &[&str]) -> bool {
        if rules.is_empty() {
            return true;
        }
        let os_name = mojang_os_name();
        let arch = mojang_arch();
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
                        .map(|a| a == arch || (a == "x86" && arch == "x86"))
                        .unwrap_or(true);
                    name_ok && arch_ok
                }
            };
            let feat_match = match &rule.features {
                None => true,
                Some(feats) => feats.iter().all(|(k, v)| enabled_features.contains(&k.as_str()) == *v),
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
            return Err(LauncherError::Validation(format!("Invalid Maven coordinate: {coord}")));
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
}

#[cfg(test)]
mod tests {
    use super::*;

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
        let rules = vec![
            Rule {
                action: "allow".into(),
                os: Some(OsRule {
                    name: Some("nonexistent_os".into()),
                    arch: None,
                }),
                features: None,
            },
        ];
        assert!(!VersionManager::is_rule_allowed(&rules, &[]));
    }
}
