use crate::error::{LauncherError, Result};
use ed25519_dalek::{Signature, Verifier, VerifyingKey};
use reqwest::Client;
use serde::{Deserialize, Serialize};

pub const CURRENT_VERSION: &str = "1.0.0";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UpdateCheckResult {
    pub current_version: String,
    pub channel: String,
    pub status: String, // "up_to_date" | "update_available" | "not_configured" | "error"
    pub latest_version: Option<String>,
    pub changelog: Option<String>,
    pub download_url: Option<String>,
    pub sha256: Option<String>,
    pub signature_hex: Option<String>,
    pub message: String,
}

#[derive(Debug, Deserialize)]
struct UpdateManifest {
    version: String,
    changelog: Option<String>,
    url: Option<String>,
    sha256: Option<String>,
    signature: Option<String>,
}

/// Manages release channels, update manifest checking, and Ed25519 signature verification.
#[derive(Clone)]
pub struct UpdateManager {
    client: Client,
}

impl UpdateManager {
    pub fn new(client: Client) -> Self {
        Self { client }
    }

    pub async fn check_for_updates(
        &self,
        channel: &str,
        manifest_url: &str,
    ) -> Result<UpdateCheckResult> {
        let trimmed = manifest_url.trim();
        if trimmed.is_empty() {
            return Ok(UpdateCheckResult {
                current_version: CURRENT_VERSION.into(),
                channel: channel.into(),
                status: "not_configured".into(),
                latest_version: None,
                changelog: None,
                download_url: None,
                sha256: None,
                signature_hex: None,
                message: "No official release update endpoint is configured yet. Set an HTTPS update manifest URL in Settings -> General to enable signed update checks.".into(),
            });
        }

        let url = format!("{trimmed}?channel={}", urlencoding::encode(channel));
        let resp = self.client.get(&url).send().await?;
        if !resp.status().is_success() {
            return Ok(UpdateCheckResult {
                current_version: CURRENT_VERSION.into(),
                channel: channel.into(),
                status: "error".into(),
                latest_version: None,
                changelog: None,
                download_url: None,
                sha256: None,
                signature_hex: None,
                message: format!("Update server responded with HTTP {}.", resp.status().as_u16()),
            });
        }

        let manifest: UpdateManifest = resp.json().await?;
        let update_available = is_newer_semver(&manifest.version, CURRENT_VERSION);

        Ok(UpdateCheckResult {
            current_version: CURRENT_VERSION.into(),
            channel: channel.into(),
            status: if update_available {
                "update_available".into()
            } else {
                "up_to_date".into()
            },
            latest_version: Some(manifest.version.clone()),
            changelog: manifest.changelog,
            download_url: manifest.url,
            sha256: manifest.sha256,
            signature_hex: manifest.signature,
            message: if update_available {
                format!("Version {} is available on the {channel} channel.", manifest.version)
            } else {
                format!("You are running the latest {channel} version ({CURRENT_VERSION}).")
            },
        })
    }

    /// Verifies an update payload's detached Ed25519 signature before staging any installer.
    pub fn verify_ed25519_signature(
        public_key_hex: &str,
        payload: &[u8],
        signature_hex: &str,
    ) -> Result<()> {
        let pk_bytes = hex::decode(public_key_hex.trim())
            .map_err(|_| LauncherError::Security("Invalid Ed25519 public key encoding".into()))?;
        let pk_arr: [u8; 32] = pk_bytes
            .try_into()
            .map_err(|_| LauncherError::Security("Ed25519 public key must be 32 bytes".into()))?;
        let verifying_key = VerifyingKey::from_bytes(&pk_arr)
            .map_err(|_| LauncherError::Security("Invalid Ed25519 public key".into()))?;

        let sig_bytes = hex::decode(signature_hex.trim())
            .map_err(|_| LauncherError::Security("Invalid Ed25519 signature encoding".into()))?;
        let sig_arr: [u8; 64] = sig_bytes
            .try_into()
            .map_err(|_| LauncherError::Security("Ed25519 signature must be 64 bytes".into()))?;
        let sig = Signature::from_bytes(&sig_arr);

        verifying_key
            .verify(payload, &sig)
            .map_err(|_| LauncherError::Security("Update signature verification FAILED. Update aborted.".into()))
    }
}

pub fn is_newer_semver(candidate: &str, current: &str) -> bool {
    let parse = |s: &str| -> Vec<u32> {
        s.split(|c: char| !c.is_ascii_digit())
            .filter_map(|p| p.parse::<u32>().ok())
            .take(3)
            .collect()
    };
    parse(candidate) > parse(current)
}

#[cfg(test)]
mod tests {
    use super::*;
    use ed25519_dalek::{Signer, SigningKey};
    use rand::rngs::OsRng;

    #[test]
    fn verifies_valid_and_rejects_tampered_ed25519_signatures() {
        let mut csprng = OsRng;
        let signing_key = SigningKey::generate(&mut csprng);
        let pub_hex = hex::encode(signing_key.verifying_key().to_bytes());
        let payload = b"jabaz-launcher-1.0.1-setup.exe";
        let sig_hex = hex::encode(signing_key.sign(payload).to_bytes());

        assert!(UpdateManager::verify_ed25519_signature(&pub_hex, payload, &sig_hex).is_ok());
        assert!(UpdateManager::verify_ed25519_signature(&pub_hex, b"tampered", &sig_hex).is_err());
        assert!(is_newer_semver("1.0.1", "1.0.0"));
        assert!(!is_newer_semver("1.0.0", "1.0.0"));
    }
}
