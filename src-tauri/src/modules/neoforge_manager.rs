use crate::error::{LauncherError, Result};
use crate::modules::fabric_manager::LoaderVersionEntry;
use reqwest::Client;
use serde::Deserialize;

const NEOFORGE_VERSIONS_URL: &str =
    "https://maven.neoforged.net/api/maven/versions/releases/net/neoforged/neoforge";
const NEOFORGE_MAVEN_BASE: &str = "https://maven.neoforged.net/releases/net/neoforged/neoforge";

#[derive(Debug, Deserialize)]
struct NeoForgeVersionsResponse {
    versions: Vec<String>,
}

#[derive(Clone)]
pub struct NeoForgeManager {
    client: Client,
}

impl NeoForgeManager {
    pub fn new(client: Client) -> Self {
        Self { client }
    }

    /// Queries official NeoForge Maven releases and filters matching entries for `mc_version`
    /// (e.g. MC `1.21.1` matches NeoForge `21.1.x`).
    pub async fn list_loader_versions(&self, mc_version: &str) -> Result<Vec<LoaderVersionEntry>> {
        let resp = self.client.get(NEOFORGE_VERSIONS_URL).send().await?;
        if !resp.status().is_success() {
            return Err(LauncherError::Api {
                status: resp.status().as_u16(),
                message: "Failed to fetch official NeoForge version metadata".into(),
            });
        }
        let data: NeoForgeVersionsResponse = resp.json().await?;
        let prefix = mc_to_neoforge_prefix(mc_version);

        let mut matching: Vec<LoaderVersionEntry> = data
            .versions
            .into_iter()
            .filter(|v| match &prefix {
                Some(p) => v.starts_with(p),
                None => false,
            })
            .rev()
            .take(40)
            .map(|v| {
                let stable = !v.contains("beta") && !v.contains("alpha");
                LoaderVersionEntry {
                    version: v,
                    stable,
                    loader: "neoforge".into(),
                }
            })
            .collect();

        if matching.is_empty() && prefix.is_some() {
            matching.shrink_to_fit();
        }
        Ok(matching)
    }

    pub fn installer_url(neoforge_version: &str) -> String {
        format!(
            "{NEOFORGE_MAVEN_BASE}/{neoforge_version}/neoforge-{neoforge_version}-installer.jar"
        )
    }
}

/// Converts MC `1.21.1` -> `21.1.` and `1.21` -> `21.0.` per NeoForge versioning scheme.
pub fn mc_to_neoforge_prefix(mc_version: &str) -> Option<String> {
    let parts: Vec<&str> = mc_version.split('.').collect();
    if parts.len() >= 2 && parts[0] == "1" {
        let minor = parts[1].parse::<u32>().ok()?;
        let patch = parts
            .get(2)
            .and_then(|p| p.parse::<u32>().ok())
            .unwrap_or(0);
        if minor >= 20 {
            return Some(format!("{minor}.{patch}."));
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn maps_mc_version_to_neoforge_prefix() {
        assert_eq!(mc_to_neoforge_prefix("1.21.1"), Some("21.1.".into()));
        assert_eq!(mc_to_neoforge_prefix("1.21"), Some("21.0.".into()));
        assert_eq!(mc_to_neoforge_prefix("1.19.4"), None);
    }
}
