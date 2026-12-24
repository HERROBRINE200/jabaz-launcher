use crate::error::{LauncherError, Result};
use crate::modules::fabric_manager::LoaderVersionEntry;
use crate::modules::version_manager::VersionMetadata;
use reqwest::Client;
use serde::Deserialize;

const QUILT_META_BASE: &str = "https://meta.quiltmc.org/v3";

#[derive(Debug, Deserialize)]
struct QuiltLoaderListItem {
    loader: QuiltLoaderInfo,
}

#[derive(Debug, Deserialize)]
struct QuiltLoaderInfo {
    version: String,
}

#[derive(Clone)]
pub struct QuiltManager {
    client: Client,
}

impl QuiltManager {
    pub fn new(client: Client) -> Self {
        Self { client }
    }

    pub async fn list_loader_versions(&self, mc_version: &str) -> Result<Vec<LoaderVersionEntry>> {
        let url = format!(
            "{QUILT_META_BASE}/versions/loader/{}",
            urlencoding::encode(mc_version)
        );
        let resp = self.client.get(&url).send().await?;
        if !resp.status().is_success() {
            return Err(LauncherError::Api {
                status: resp.status().as_u16(),
                message: format!("Failed to fetch Quilt loaders for Minecraft {mc_version}"),
            });
        }
        let items: Vec<QuiltLoaderListItem> = resp.json().await?;
        Ok(items
            .into_iter()
            .map(|i| {
                let stable =
                    !i.loader.version.contains("beta") && !i.loader.version.contains("alpha");
                LoaderVersionEntry {
                    version: i.loader.version,
                    stable,
                    loader: "quilt".into(),
                }
            })
            .collect())
    }

    pub async fn fetch_profile_json(
        &self,
        mc_version: &str,
        loader_version: &str,
    ) -> Result<VersionMetadata> {
        let url = format!(
            "{QUILT_META_BASE}/versions/loader/{}/{}/profile/json",
            urlencoding::encode(mc_version),
            urlencoding::encode(loader_version)
        );
        let resp = self.client.get(&url).send().await?;
        if !resp.status().is_success() {
            return Err(LauncherError::Api {
                status: resp.status().as_u16(),
                message: format!(
                    "Failed to fetch Quilt profile JSON for {mc_version} / {loader_version}"
                ),
            });
        }
        let meta: VersionMetadata = resp.json().await?;
        Ok(meta)
    }
}
