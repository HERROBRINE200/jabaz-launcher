use crate::error::{LauncherError, Result};
use crate::modules::fabric_manager::LoaderVersionEntry;
use reqwest::Client;
use serde::Deserialize;
use std::collections::HashMap;

const FORGE_PROMOTIONS_URL: &str =
    "https://files.minecraftforge.net/net/minecraftforge/forge/promotions_slim.json";
const FORGE_MAVEN_BASE: &str = "https://maven.minecraftforge.net/net/minecraftforge/forge";

#[derive(Debug, Deserialize)]
struct ForgePromotions {
    promos: HashMap<String, String>,
}

#[derive(Clone)]
pub struct ForgeManager {
    client: Client,
}

impl ForgeManager {
    pub fn new(client: Client) -> Self {
        Self { client }
    }

    pub async fn list_loader_versions(&self, mc_version: &str) -> Result<Vec<LoaderVersionEntry>> {
        let resp = self.client.get(FORGE_PROMOTIONS_URL).send().await?;
        if !resp.status().is_success() {
            return Err(LauncherError::Api {
                status: resp.status().as_u16(),
                message: "Failed to fetch official Minecraft Forge promotions metadata".into(),
            });
        }
        let promos: ForgePromotions = resp.json().await?;
        let mut versions = Vec::new();
        let rec_key = format!("{mc_version}-recommended");
        let latest_key = format!("{mc_version}-latest");

        if let Some(rec) = promos.promos.get(&rec_key) {
            versions.push(LoaderVersionEntry {
                version: rec.clone(),
                stable: true,
                loader: "forge".into(),
            });
        }
        if let Some(latest) = promos.promos.get(&latest_key) {
            if !versions.iter().any(|v| v.version == *latest) {
                versions.push(LoaderVersionEntry {
                    version: latest.clone(),
                    stable: false,
                    loader: "forge".into(),
                });
            }
        }
        Ok(versions)
    }

    pub fn installer_url(mc_version: &str, forge_version: &str) -> String {
        let full = format!("{mc_version}-{forge_version}");
        format!("{FORGE_MAVEN_BASE}/{full}/forge-{full}-installer.jar")
    }
}
