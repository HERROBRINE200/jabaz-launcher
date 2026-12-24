use crate::error::{LauncherError, Result};
use aes_gcm::{
    aead::{Aead, KeyInit, OsRng},
    Aes256Gcm, Nonce,
};
use base64::{engine::general_purpose::STANDARD as B64, Engine};
use rand::RngCore;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::fs;
use std::path::PathBuf;
use std::sync::Mutex;
use zeroize::Zeroize;

const SERVICE_NAME: &str = "com.jabaz.launcher";

/// Encrypted key-value credential container used strictly as a fallback when
/// an OS Secret Service daemon is unavailable (for example, headless Linux).
/// On Windows, macOS, and desktop Linux with keyring, OS native credential vaults are preferred.
#[derive(Debug, Serialize, Deserialize)]
struct EncryptedVault {
    nonce: String,
    ciphertext: String,
}

#[derive(Debug)]
pub struct SecureStorage {
    fallback_path: PathBuf,
    key_material: [u8; 32],
    memory_cache: Mutex<HashMap<String, String>>,
}

impl Drop for SecureStorage {
    fn drop(&mut self) {
        self.key_material.zeroize();
    }
}

impl SecureStorage {
    pub fn new(fallback_path: PathBuf) -> Self {
        // Derive a deterministic machine+path bound key for AES-256-GCM fallback.
        // Never logs or serializes key material.
        let mut hasher = Sha256::new();
        hasher.update(b"JABAZ-LAUNCHER-VAULT-V1:");
        hasher.update(SERVICE_NAME.as_bytes());
        hasher.update(fallback_path.to_string_lossy().as_bytes());
        if let Ok(user) = std::env::var("USER").or_else(|_| std::env::var("USERNAME")) {
            hasher.update(user.as_bytes());
        }
        if let Ok(home) = std::env::var("HOME").or_else(|_| std::env::var("USERPROFILE")) {
            hasher.update(home.as_bytes());
        }
        let digest = hasher.finalize();
        let mut key_material = [0u8; 32];
        key_material.copy_from_slice(&digest);

        Self {
            fallback_path,
            key_material,
            memory_cache: Mutex::new(HashMap::new()),
        }
    }

    pub fn set_secret(&self, key: &str, value: &str) -> Result<()> {
        // First attempt native OS credential store (Windows Credential Manager, macOS Keychain, Secret Service).
        if let Ok(entry) = keyring::Entry::new(SERVICE_NAME, key) {
            if entry.set_password(value).is_ok() {
                if let Ok(mut cache) = self.memory_cache.lock() {
                    cache.insert(key.to_string(), value.to_string());
                }
                return Ok(());
            }
        }

        // Fallback: AES-256-GCM encrypted vault file with restrictive permissions.
        let mut map = self.load_fallback_map().unwrap_or_default();
        map.insert(key.to_string(), value.to_string());
        self.save_fallback_map(&map)?;
        if let Ok(mut cache) = self.memory_cache.lock() {
            cache.insert(key.to_string(), value.to_string());
        }
        Ok(())
    }

    pub fn get_secret(&self, key: &str) -> Result<Option<String>> {
        if let Ok(cache) = self.memory_cache.lock() {
            if let Some(v) = cache.get(key) {
                return Ok(Some(v.clone()));
            }
        }

        if let Ok(entry) = keyring::Entry::new(SERVICE_NAME, key) {
            match entry.get_password() {
                Ok(val) => {
                    if let Ok(mut cache) = self.memory_cache.lock() {
                        cache.insert(key.to_string(), val.clone());
                    }
                    return Ok(Some(val));
                }
                Err(keyring::Error::NoEntry) => {}
                Err(_) => {}
            }
        }

        let map = self.load_fallback_map().unwrap_or_default();
        if let Some(val) = map.get(key).cloned() {
            if let Ok(mut cache) = self.memory_cache.lock() {
                cache.insert(key.to_string(), val.clone());
            }
            return Ok(Some(val));
        }
        Ok(None)
    }

    pub fn delete_secret(&self, key: &str) -> Result<()> {
        if let Ok(mut cache) = self.memory_cache.lock() {
            cache.remove(key);
        }
        if let Ok(entry) = keyring::Entry::new(SERVICE_NAME, key) {
            let _ = entry.delete_credential();
        }
        if self.fallback_path.exists() {
            let mut map = self.load_fallback_map().unwrap_or_default();
            if map.remove(key).is_some() {
                self.save_fallback_map(&map)?;
            }
        }
        Ok(())
    }

    pub fn has_secret(&self, key: &str) -> bool {
        self.get_secret(key).ok().flatten().is_some()
    }

    fn load_fallback_map(&self) -> Result<HashMap<String, String>> {
        if !self.fallback_path.exists() {
            return Ok(HashMap::new());
        }
        let raw = fs::read_to_string(&self.fallback_path)?;
        let vault: EncryptedVault = serde_json::from_str(&raw)?;
        let nonce_bytes = B64
            .decode(vault.nonce)
            .map_err(|e| LauncherError::Security(format!("Invalid vault nonce: {e}")))?;
        let ct_bytes = B64
            .decode(vault.ciphertext)
            .map_err(|e| LauncherError::Security(format!("Invalid vault ciphertext: {e}")))?;
        let cipher = Aes256Gcm::new_from_slice(&self.key_material)
            .map_err(|e| LauncherError::Security(format!("Cipher init error: {e}")))?;
        let nonce = Nonce::from_slice(&nonce_bytes);
        let mut plaintext = cipher
            .decrypt(nonce, ct_bytes.as_ref())
            .map_err(|_| LauncherError::Security("Failed to decrypt credential vault".into()))?;
        let map: HashMap<String, String> = serde_json::from_slice(&plaintext)?;
        plaintext.zeroize();
        Ok(map)
    }

    fn save_fallback_map(&self, map: &HashMap<String, String>) -> Result<()> {
        let mut plaintext = serde_json::to_vec(map)?;
        let mut nonce_bytes = [0u8; 12];
        OsRng.fill_bytes(&mut nonce_bytes);
        let cipher = Aes256Gcm::new_from_slice(&self.key_material)
            .map_err(|e| LauncherError::Security(format!("Cipher init error: {e}")))?;
        let nonce = Nonce::from_slice(&nonce_bytes);
        let ciphertext = cipher
            .encrypt(nonce, plaintext.as_ref())
            .map_err(|_| LauncherError::Security("Failed to encrypt credential vault".into()))?;
        plaintext.zeroize();

        let vault = EncryptedVault {
            nonce: B64.encode(nonce_bytes),
            ciphertext: B64.encode(ciphertext),
        };
        if let Some(parent) = self.fallback_path.parent() {
            fs::create_dir_all(parent)?;
        }
        fs::write(&self.fallback_path, serde_json::to_string(&vault)?)?;

        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let _ = fs::set_permissions(&self.fallback_path, fs::Permissions::from_mode(0o600));
        }
        Ok(())
    }
}
