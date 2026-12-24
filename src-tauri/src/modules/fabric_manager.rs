use crate::error::{LauncherError, Result};
use crate::modules::version_manager::VersionMetadata;
use reqwest::Client;
use serde::{Deserialize, Serialize};

const FABRIC_META_BASE: &str = "https://meta.fabricmc.net/v2";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LoaderVersionEntry {
    pub version: String,
    pub stable: bool,
    pub loader: String,
}

#[derive(Debug, Deserialize)]
struct FabricLoaderListItem {
    loader: FabricLoaderInfo,
}

#[derive(Debug, Deserialize)]
struct FabricLoaderInfo {
    version: String,
    stable: bool,
}

#[derive(Clone)]
pub struct FabricManager {
    client: Client,
}

impl FabricManager {
    pub fn new(client: Client) -> Self {
        Self { client }
    }

    pub async fn list_loader_versions(&self, mc_version: &str) -> Result<Vec<LoaderVersionEntry>> {
        let url = format!(
            "{FABRIC_META_BASE}/versions/loader/{}",
            urlencoding::encode(mc_version)
        );
        let resp = self.client.get(&url).send().await?;
        if !resp.status().is_success() {
            return Err(LauncherError::Api {
                status: resp.status().as_u16(),
                message: format!("Failed to fetch Fabric loaders for Minecraft {mc_version}"),
            });
        }
        let items: Vec<FabricLoaderListItem> = resp.json().await?;
        Ok(items
            .into_iter()
            .map(|i| LoaderVersionEntry {
                version: i.loader.version,
                stable: i.loader.stable,
                loader: "fabric".into(),
            })
            .collect())
    }

    pub async fn fetch_profile_json(
        &self,
        mc_version: &str,
        loader_version: &str,
    ) -> Result<VersionMetadata> {
        let url = format!(
            "{FABRIC_META_BASE}/versions/loader/{}/{}/profile/json",
            urlencoding::encode(mc_version),
            urlencoding::encode(loader_version)
        );
        let resp = self.client.get(&url).send().await?;
        if !resp.status().is_success() {
            return Err(LauncherError::Api {
                status: resp.status().as_u16(),
                message: format!(
                    "Failed to fetch Fabric profile JSON for {mc_version} / {loader_version}"
                ),
            });
        }
        let meta: VersionMetadata = resp.json().await?;
        Ok(meta)
    }
}
