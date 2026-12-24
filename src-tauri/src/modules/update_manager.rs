use crate::error::{LauncherError, Result};
use crate::modules::download_engine::{DownloadEngine, DownloadRequest};
use crate::modules::launcher_core::{ensure_https_url, sanitize_filename, verify_file_hash};
use crate::modules::secure_storage::SecureStorage;
use ed25519_dalek::{Signature, Verifier, VerifyingKey};
use reqwest::Client;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;

pub const CURRENT_VERSION: &str = env!("CARGO_PKG_VERSION");

/// Canonical signed update manifest format v1.
/// The detached Ed25519 signature authenticates `canonical_manifest_payload(manifest)`.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SignedUpdateManifest {
    pub format_version: u32,
    pub channel: String,
    pub version: String,
    pub published_at: String,
    pub changelog: String,
    pub artifact_name: String,
    pub artifact_url: String,
    pub expected_size_bytes: u64,
    pub sha256: String,
    pub signature_hex: String,
    #[serde(default)]
    pub min_supported_version: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UpdateCheckResult {
    pub current_version: String,
    pub channel: String,
    pub status: String, // "up_to_date" | "update_available" | "not_configured" | "error" | "unsigned_rejected"
    pub latest_version: Option<String>,
    pub changelog: Option<String>,
    pub download_url: Option<String>,
    pub artifact_name: Option<String>,
    pub expected_size_bytes: Option<u64>,
    pub sha256: Option<String>,
    pub signature_hex: Option<String>,
    pub signature_verified: bool,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StagedUpdate {
    pub version: String,
    pub staged_path: String,
    pub sha256: String,
    pub size_bytes: u64,
    pub rollback_marker: String,
    pub verified: bool,
}

/// Manages release channels, HTTPS signed manifest verification, safe staging,
/// SHA-256 + Ed25519 + exact size checks, downgrade prevention, and rollback markers.
#[derive(Clone)]
pub struct UpdateManager {
    client: Client,
    updates_dir: PathBuf,
    secure_storage: Arc<SecureStorage>,
}

impl UpdateManager {
    pub fn new(client: Client, updates_dir: PathBuf, secure_storage: Arc<SecureStorage>) -> Self {
        Self {
            client,
            updates_dir,
            secure_storage,
        }
    }

    pub fn set_public_key_hex(&self, pub_hex: &str) -> Result<()> {
        let trimmed = pub_hex.trim();
        if trimmed.is_empty() {
            return self.secure_storage.delete_secret("update_ed25519_pubkey");
        }
        let bytes = hex::decode(trimmed).map_err(|_| {
            LauncherError::Validation("Ed25519 public key must be valid hex".into())
        })?;
        if bytes.len() != 32 {
            return Err(LauncherError::Validation(
                "Ed25519 public key must be exactly 32 bytes (64 hex chars)".into(),
            ));
        }
        self.secure_storage
            .set_secret("update_ed25519_pubkey", trimmed)
    }

    pub fn get_public_key_hex(&self) -> Option<String> {
        self.secure_storage
            .get_secret("update_ed25519_pubkey")
            .ok()
            .flatten()
            .filter(|s| !s.trim().is_empty())
            .or_else(|| {
                std::env::var("JABAZ_UPDATE_PUBKEY")
                    .ok()
                    .filter(|s| !s.trim().is_empty())
            })
    }

    pub async fn check_for_updates(
        &self,
        channel: &str,
        manifest_url: &str,
        allow_downgrade: bool,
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
                artifact_name: None,
                expected_size_bytes: None,
                sha256: None,
                signature_hex: None,
                signature_verified: false,
                message: "No official release update endpoint is configured yet. Set an HTTPS signed manifest URL in Settings -> General and configure your Ed25519 public key.".into(),
            });
        }

        // Strict HTTPS-only enforcement.
        ensure_https_url(trimmed)?;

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
                artifact_name: None,
                expected_size_bytes: None,
                sha256: None,
                signature_hex: None,
                signature_verified: false,
                message: format!(
                    "Update server responded with HTTP {}.",
                    resp.status().as_u16()
                ),
            });
        }

        let manifest: SignedUpdateManifest = resp.json().await?;
        self.validate_manifest(&manifest, channel, allow_downgrade)
    }

    /// Validates HTTPS artifact URL, channel match, downgrade rules, and Ed25519 signature.
    pub fn validate_manifest(
        &self,
        manifest: &SignedUpdateManifest,
        expected_channel: &str,
        allow_downgrade: bool,
    ) -> Result<UpdateCheckResult> {
        ensure_https_url(&manifest.artifact_url)?;

        if manifest.channel != expected_channel {
            return Err(LauncherError::Security(format!(
                "Update manifest channel mismatch (expected '{expected_channel}', got '{}')",
                manifest.channel
            )));
        }

        let Some(pubkey_hex) = self.get_public_key_hex() else {
            return Ok(UpdateCheckResult {
                current_version: CURRENT_VERSION.into(),
                channel: expected_channel.into(),
                status: "unsigned_rejected".into(),
                latest_version: Some(manifest.version.clone()),
                changelog: Some(manifest.changelog.clone()),
                download_url: None,
                artifact_name: None,
                expected_size_bytes: None,
                sha256: None,
                signature_hex: None,
                signature_verified: false,
                message: "Refusing unsigned/unverified update: no Ed25519 release public key is configured.".into(),
            });
        };

        let canonical = canonical_manifest_payload(manifest);
        Self::verify_ed25519_signature(&pubkey_hex, canonical.as_bytes(), &manifest.signature_hex)?;

        if !allow_downgrade && is_older_semver(&manifest.version, CURRENT_VERSION) {
            return Err(LauncherError::Security(format!(
                "Downgrade rejected: manifest version {} is older than installed {CURRENT_VERSION}",
                manifest.version
            )));
        }

        let update_available = is_newer_semver(&manifest.version, CURRENT_VERSION);
        Ok(UpdateCheckResult {
            current_version: CURRENT_VERSION.into(),
            channel: expected_channel.into(),
            status: if update_available {
                "update_available".into()
            } else {
                "up_to_date".into()
            },
            latest_version: Some(manifest.version.clone()),
            changelog: Some(manifest.changelog.clone()),
            download_url: Some(manifest.artifact_url.clone()),
            artifact_name: Some(manifest.artifact_name.clone()),
            expected_size_bytes: Some(manifest.expected_size_bytes),
            sha256: Some(manifest.sha256.clone()),
            signature_hex: Some(manifest.signature_hex.clone()),
            signature_verified: true,
            message: if update_available {
                format!(
                    "Verified update {} is available on the {expected_channel} channel.",
                    manifest.version
                )
            } else {
                format!(
                    "You are running the latest {expected_channel} version ({CURRENT_VERSION})."
                )
            },
        })
    }

    /// Downloads, verifies SHA-256 + exact size + Ed25519 manifest signature, and stages the installer safely.
    /// NEVER executes the installer automatically without explicit user handoff.
    pub async fn download_and_stage_update(
        &self,
        manifest: &SignedUpdateManifest,
        expected_channel: &str,
        allow_downgrade: bool,
        downloader: &DownloadEngine,
        app: Option<&tauri::AppHandle>,
    ) -> Result<StagedUpdate> {
        let validation = self.validate_manifest(manifest, expected_channel, allow_downgrade)?;
        if !validation.signature_verified {
            return Err(LauncherError::Security(
                "Update signature verification is required before staging.".into(),
            ));
        }

        let safe_name = sanitize_filename(&manifest.artifact_name)?;
        fs::create_dir_all(&self.updates_dir)?;
        let staged_path = self.updates_dir.join(&safe_name);

        downloader
            .download_file(
                DownloadRequest {
                    label: format!("JABAZ Launcher Update {}", manifest.version),
                    url: manifest.artifact_url.clone(),
                    dest_path: staged_path.clone(),
                    expected_hash: Some(manifest.sha256.clone()),
                },
                None,
                app,
            )
            .await?;

        // Double-check exact file size and SHA-256 after staging.
        let actual_size = fs::metadata(&staged_path)?.len();
        if actual_size != manifest.expected_size_bytes {
            let _ = fs::remove_file(&staged_path);
            return Err(LauncherError::Security(format!(
                "Update size mismatch: expected {} bytes, got {actual_size} bytes. Staged file removed.",
                manifest.expected_size_bytes
            )));
        }
        if let Err(err) = verify_file_hash(&staged_path, &manifest.sha256) {
            let _ = fs::remove_file(&staged_path);
            return Err(err);
        }

        // Write rollback recovery marker so a failed installer run can report previous version cleanly.
        let rollback_marker = self.updates_dir.join("rollback_state.json");
        let rollback_json = serde_json::json!({
            "previous_version": CURRENT_VERSION,
            "staged_version": manifest.version,
            "staged_file": staged_path.to_string_lossy(),
            "sha256": manifest.sha256,
            "staged_at": chrono::Utc::now().to_rfc3339(),
        });
        fs::write(
            &rollback_marker,
            serde_json::to_string_pretty(&rollback_json)?,
        )?;

        Ok(StagedUpdate {
            version: manifest.version.clone(),
            staged_path: staged_path.to_string_lossy().to_string(),
            sha256: manifest.sha256.clone(),
            size_bytes: actual_size,
            rollback_marker: rollback_marker.to_string_lossy().to_string(),
            verified: true,
        })
    }

    pub fn verify_staged_file(
        path: &Path,
        expected_sha256: &str,
        expected_size: u64,
    ) -> Result<()> {
        let size = fs::metadata(path)?.len();
        if size != expected_size {
            return Err(LauncherError::Security(format!(
                "Staged update size mismatch ({size} != {expected_size})"
            )));
        }
        verify_file_hash(path, expected_sha256)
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

        verifying_key.verify(payload, &sig).map_err(|_| {
            LauncherError::Security("Update signature verification FAILED. Update aborted.".into())
        })
    }
}

/// Deterministic canonical string signed by the release pipeline's Ed25519 private key.
pub fn canonical_manifest_payload(m: &SignedUpdateManifest) -> String {
    format!(
        "v{}|{}|{}|{}|{}|{}|{}",
        m.format_version,
        m.channel,
        m.version,
        m.artifact_name,
        m.artifact_url,
        m.expected_size_bytes,
        m.sha256.to_ascii_lowercase()
    )
}

fn parse_semver(s: &str) -> (u32, u32, u32) {
    let mut parts = s
        .trim_start_matches('v')
        .split(['.', '-', '+'])
        .filter_map(|p| p.parse::<u32>().ok());
    (
        parts.next().unwrap_or(0),
        parts.next().unwrap_or(0),
        parts.next().unwrap_or(0),
    )
}

pub fn is_newer_semver(candidate: &str, current: &str) -> bool {
    parse_semver(candidate) > parse_semver(current)
}

pub fn is_older_semver(candidate: &str, current: &str) -> bool {
    parse_semver(candidate) < parse_semver(current)
}

#[cfg(test)]
mod tests {
    use super::*;
    use ed25519_dalek::{Signer, SigningKey};
    use rand::rngs::OsRng;
    use tempfile::tempdir;

    #[test]
    fn verifies_signed_manifest_and_rejects_tampering_and_downgrades() {
        let dir = tempdir().unwrap();
        let storage = Arc::new(SecureStorage::new(dir.path().join("vault.enc")));
        let mgr = UpdateManager::new(reqwest::Client::new(), dir.path().join("updates"), storage);

        let mut csprng = OsRng;
        let signing_key = SigningKey::generate(&mut csprng);
        let pub_hex = hex::encode(signing_key.verifying_key().to_bytes());
        mgr.set_public_key_hex(&pub_hex).unwrap();

        let (cur_major, cur_minor, _) = parse_semver(env!("CARGO_PKG_VERSION"));
        let newer_version = format!("{}.{}.0", cur_major, cur_minor + 1);

        let mut manifest = SignedUpdateManifest {
            format_version: 1,
            channel: "stable".into(),
            version: newer_version,
            published_at: "2026-12-24T00:00:00Z".into(),
            changelog: "Forge/NeoForge launch fixes".into(),
            artifact_name: "JABAZ-Launcher-Setup-x64.exe".into(),
            artifact_url: "https://updates.example.com/JABAZ-Launcher-Setup-x64.exe".into(),
            expected_size_bytes: 123456,
            sha256: "a".repeat(64),
            signature_hex: String::new(),
            min_supported_version: None,
        };
        let payload = canonical_manifest_payload(&manifest);
        manifest.signature_hex = hex::encode(signing_key.sign(payload.as_bytes()).to_bytes());

        let ok = mgr.validate_manifest(&manifest, "stable", false).unwrap();
        assert_eq!(ok.status, "update_available");
        assert!(ok.signature_verified);

        // Tamper URL -> must reject
        let mut tampered = manifest.clone();
        tampered.artifact_url = "https://evil.example.com/malware.exe".into();
        assert!(mgr.validate_manifest(&tampered, "stable", false).is_err());

        // HTTP URL -> must reject
        let mut http_m = manifest.clone();
        http_m.artifact_url = "http://updates.example.com/app.exe".into();
        assert!(mgr.validate_manifest(&http_m, "stable", false).is_err());

        // Downgrade -> must reject
        let mut older = manifest.clone();
        older.version = "0.5.0".into();
        older.signature_hex = hex::encode(
            signing_key
                .sign(canonical_manifest_payload(&older).as_bytes())
                .to_bytes(),
        );
        assert!(mgr.validate_manifest(&older, "stable", false).is_err());
        assert!(is_newer_semver("1.0.1", "1.0.0"));
        assert!(!is_newer_semver("1.0.0", "1.0.0"));
    }
}
