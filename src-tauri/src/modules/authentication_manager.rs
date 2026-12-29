use crate::error::{LauncherError, Result};
use crate::modules::database::Database;
use crate::modules::secure_storage::SecureStorage;
use chrono::{Duration, Utc};
use reqwest::Client;
use rusqlite::params;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

const MS_DEVICE_CODE_URL: &str = "https://login.microsoftonline.com/common/oauth2/v2.0/devicecode";
const MS_TOKEN_URL: &str = "https://login.microsoftonline.com/common/oauth2/v2.0/token";
const XBL_AUTH_URL: &str = "https://user.auth.xboxlive.com/user/authenticate";
const XSTS_AUTH_URL: &str = "https://xsts.auth.xboxlive.com/xsts/authorize";
const MC_LOGIN_URL: &str = "https://api.minecraftservices.com/authentication/login_with_xbox";
const MC_ENTITLEMENTS_URL: &str = "https://api.minecraftservices.com/entitlements/mcstore";
const MC_PROFILE_URL: &str = "https://api.minecraftservices.com/minecraft/profile";
const MS_SCOPE: &str = "XboxLive.signin offline_access";

/// Public account record safe to serialize to frontend JavaScript.
/// NEVER contains access tokens or refresh tokens.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AccountSummary {
    pub id: String,
    pub uuid: String,
    pub username: String,
    pub account_type: String,
    pub skin_url: Option<String>,
    pub cape_url: Option<String>,
    pub is_active: bool,
    pub entitlement_verified: bool,
    pub expires_at: Option<String>,
    pub session_expired: bool,
    pub created_at: String,
}

/// Device code challenge returned to UI so the user signs in on Microsoft's official website.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DeviceCodeChallenge {
    pub device_code: String,
    pub user_code: String,
    pub verification_uri: String,
    pub expires_in: u64,
    pub interval: u64,
    pub message: String,
}

/// Internal credential bundle stored strictly in OS SecureStorage, never sent to frontend.
#[derive(Debug, Clone, Serialize, Deserialize)]
struct StoredCredentials {
    ms_refresh_token: String,
    mc_access_token: String,
    expires_at: String,
    #[serde(default)]
    xuid: Option<String>,
}

#[derive(Debug, Deserialize)]
struct MsTokenResponse {
    access_token: String,
    refresh_token: Option<String>,
    #[allow(dead_code)]
    expires_in: Option<i64>,
}

#[derive(Debug, Deserialize)]
struct XboxAuthResponse {
    #[serde(rename = "Token")]
    token: String,
    #[serde(rename = "DisplayClaims")]
    display_claims: DisplayClaims,
}

#[derive(Debug, Deserialize)]
struct DisplayClaims {
    xui: Vec<XuiClaim>,
}

#[derive(Debug, Deserialize)]
struct XuiClaim {
    uhs: String,
    xid: Option<String>,
}

#[derive(Debug, Deserialize)]
struct McLoginResponse {
    access_token: String,
    expires_in: i64,
}

#[derive(Debug, Deserialize)]
struct McEntitlementsResponse {
    items: Vec<McEntitlementItem>,
}

#[derive(Debug, Deserialize)]
struct McEntitlementItem {
    name: String,
}

#[derive(Debug, Deserialize)]
struct McProfileResponse {
    id: String,
    name: String,
    skins: Option<Vec<McTexture>>,
    capes: Option<Vec<McTexture>>,
}

#[derive(Debug, Deserialize)]
struct McTexture {
    state: Option<String>,
    url: String,
}

/// Internal launch session resolved solely in the Rust backend immediately before launching Java.
pub struct LaunchAuthSession {
    pub username: String,
    pub uuid: String,
    pub access_token: String,
    pub xuid: Option<String>,
    pub user_type: String,
}

/// Manages legitimate Microsoft -> Xbox Live -> XSTS -> Minecraft Services authentication.
/// Zero password handling, zero token exposure to frontend, zero ownership bypass.
#[derive(Clone)]
pub struct AuthenticationManager {
    client: Client,
    db: Database,
    secure_storage: std::sync::Arc<SecureStorage>,
    login_cancel: std::sync::Arc<std::sync::Mutex<Option<tokio_util::sync::CancellationToken>>>,
}

impl AuthenticationManager {
    pub fn new(
        client: Client,
        db: Database,
        secure_storage: std::sync::Arc<SecureStorage>,
    ) -> Self {
        Self {
            client,
            db,
            secure_storage,
            login_cancel: std::sync::Arc::new(std::sync::Mutex::new(None)),
        }
    }

    /// Cancels any active Microsoft device-code polling flow immediately.
    pub fn cancel_login(&self) {
        if let Ok(mut guard) = self.login_cancel.lock() {
            if let Some(tok) = guard.take() {
                tok.cancel();
            }
        }
    }

    /// Reads the configured Azure AD application Client ID (keystore, runtime env, or compile-time env).
    /// JABAZ Client does not hardcode unauthorized third-party Client IDs.
    pub fn get_client_id(&self) -> Option<String> {
        if let Ok(Some(val)) = self.secure_storage.get_secret("ms_oauth_client_id") {
            let trimmed = val.trim();
            if !trimmed.is_empty() {
                return Some(trimmed.to_string());
            }
        }
        if let Ok(val) = std::env::var("JABAZ_MS_CLIENT_ID") {
            let trimmed = val.trim();
            if !trimmed.is_empty() {
                return Some(trimmed.to_string());
            }
        }
        option_env!("JABAZ_MS_CLIENT_ID")
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(String::from)
    }

    pub fn set_client_id(&self, client_id: &str) -> Result<()> {
        let trimmed = client_id
            .trim()
            .trim_matches(|c| c == '"' || c == '\'' || c == '{' || c == '}');
        if trimmed.is_empty() {
            return self.secure_storage.delete_secret("ms_oauth_client_id");
        }
        let parsed = uuid::Uuid::parse_str(trimmed).map_err(|_| {
            LauncherError::Validation(
                "Microsoft Entra / Azure AD Client ID must be a valid GUID/UUID".into(),
            )
        })?;
        self.secure_storage
            .set_secret("ms_oauth_client_id", &parsed.to_string())
    }

    pub fn list_accounts(&self) -> Result<Vec<AccountSummary>> {
        let now = Utc::now();
        self.db.with_conn(|conn| {
            let mut stmt = conn.prepare(
                "SELECT id, uuid, username, skin_url, cape_url, is_active,
                        entitlement_verified, expires_at, created_at
                 FROM accounts ORDER BY is_active DESC, username ASC",
            )?;
            let rows = stmt
                .query_map([], |row| {
                    let entitlement_verified = row.get::<_, i64>(6)? != 0;
                    let expires_at: Option<String> = row.get(7)?;
                    let session_expired = if !entitlement_verified {
                        false
                    } else {
                        expires_at
                            .as_deref()
                            .and_then(|s| chrono::DateTime::parse_from_rfc3339(s).ok())
                            .map(|dt| dt < now)
                            .unwrap_or(true)
                    };
                    let account_type = if entitlement_verified {
                        "microsoft".to_string()
                    } else {
                        "cracked".to_string()
                    };
                    Ok(AccountSummary {
                        id: row.get(0)?,
                        uuid: row.get(1)?,
                        username: row.get(2)?,
                        account_type,
                        skin_url: row.get(3)?,
                        cape_url: row.get(4)?,
                        is_active: row.get::<_, i64>(5)? != 0,
                        entitlement_verified,
                        expires_at,
                        session_expired,
                        created_at: row.get(8)?,
                    })
                })?
                .collect::<std::result::Result<Vec<_>, _>>()?;
            Ok(rows)
        })
    }

    pub fn set_active_account(&self, account_id: &str) -> Result<()> {
        self.db.with_conn_mut(|conn| {
            let tx = conn.transaction()?;
            tx.execute("UPDATE accounts SET is_active = 0", [])?;
            let changed = tx.execute(
                "UPDATE accounts SET is_active = 1, updated_at = ?1 WHERE id = ?2",
                params![Utc::now().to_rfc3339(), account_id],
            )?;
            if changed == 0 {
                return Err(LauncherError::NotFound("Account not found".into()));
            }
            tx.commit()?;
            Ok(())
        })
    }

    pub fn logout_account(&self, account_id: &str) -> Result<()> {
        let uuid_opt: Option<String> = self.db.with_conn(|conn| {
            let res = conn.query_row(
                "SELECT uuid FROM accounts WHERE id = ?1",
                params![account_id],
                |r| r.get(0),
            );
            match res {
                Ok(u) => Ok(Some(u)),
                Err(rusqlite::Error::QueryReturnedNoRows) => Ok(None),
                Err(e) => Err(e.into()),
            }
        })?;
        if let Some(uuid) = uuid_opt {
            let _ = self.secure_storage.delete_secret(&Self::cred_key(&uuid));
        }
        self.db.with_conn(|conn| {
            conn.execute("DELETE FROM accounts WHERE id = ?1", params![account_id])?;
            Ok(())
        })
    }

    /// Starts official Microsoft OAuth 2.0 Device Code Flow.
    pub async fn start_device_code_login(&self) -> Result<DeviceCodeChallenge> {
        let client_id = self.get_client_id().ok_or_else(|| {
            LauncherError::ConfigRequired(
                "Microsoft OAuth Client ID is not configured. Register an Azure AD / Microsoft Entra desktop app with public client flows enabled and configure its Client ID in Accounts or via JABAZ_MS_CLIENT_ID.".into(),
            )
        })?;

        let resp = self
            .client
            .post(MS_DEVICE_CODE_URL)
            .form(&[("client_id", client_id.as_str()), ("scope", MS_SCOPE)])
            .send()
            .await?;

        if !resp.status().is_success() {
            let status = resp.status().as_u16();
            let err_json: serde_json::Value = resp.json().await.unwrap_or_default();
            let code = err_json["error"].as_str().unwrap_or("unknown_error");
            let hint = match code {
                "invalid_client" => "Azure Client ID galat hai ya exist nahi karta. Double-check GUID.",
                "unauthorized_client" => "Azure App Registration mein 'Allow public client flows' ON karo aur 'Personal Microsoft accounts' enable karo.",
                "invalid_scope" => "OAuth scope mismatch. Verify XboxLive.signin & offline_access are allowed.",
                _ => "Verify your Azure Entra Client ID has 'Allow public client flows' enabled and supports Personal Microsoft accounts.",
            };
            return Err(LauncherError::Auth(format!(
                "Microsoft OAuth start fail hua (HTTP {status}, {code}). {hint}"
            )));
        }

        let json: serde_json::Value = resp.json().await?;
        let device_code = json["device_code"]
            .as_str()
            .ok_or_else(|| LauncherError::Auth("Missing device_code in response".into()))?
            .to_string();
        let user_code = json["user_code"]
            .as_str()
            .ok_or_else(|| LauncherError::Auth("Missing user_code in response".into()))?
            .to_string();
        let verification_uri = json["verification_uri"]
            .as_str()
            .unwrap_or("https://www.microsoft.com/link")
            .to_string();
        let expires_in = json["expires_in"].as_u64().unwrap_or(900);
        let interval = json["interval"].as_u64().unwrap_or(5);
        let message = json["message"]
            .as_str()
            .unwrap_or("Open the link and enter the code to sign in with Microsoft.")
            .to_string();

        Ok(DeviceCodeChallenge {
            device_code,
            user_code,
            verification_uri,
            expires_in,
            interval,
            message,
        })
    }

    /// Polls Microsoft OAuth token endpoint until authorization succeeds, then completes
    /// Xbox Live -> XSTS -> Minecraft Services -> Entitlement -> Profile chain.
    pub async fn complete_device_code_login(
        &self,
        device_code: &str,
        interval_secs: u64,
    ) -> Result<AccountSummary> {
        let client_id = self.get_client_id().ok_or_else(|| {
            LauncherError::ConfigRequired("Microsoft OAuth Client ID is not configured.".into())
        })?;
        // Replace any previous pending login token cleanly.
        let token = tokio_util::sync::CancellationToken::new();
        if let Ok(mut guard) = self.login_cancel.lock() {
            if let Some(prev) = guard.take() {
                prev.cancel();
            }
            *guard = Some(token.clone());
        }

        let mut poll_secs = interval_secs.clamp(3, 15);
        let deadline = tokio::time::Instant::now() + std::time::Duration::from_secs(300);

        let ms_token_res: Result<MsTokenResponse> = loop {
            if token.is_cancelled() {
                break Err(LauncherError::Cancelled);
            }
            if tokio::time::Instant::now() >= deadline {
                break Err(LauncherError::Auth(
                    "Microsoft sign-in timed out (5 min). Dobara try karo.".into(),
                ));
            }
            let resp = self
                .client
                .post(MS_TOKEN_URL)
                .form(&[
                    ("client_id", client_id.as_str()),
                    ("grant_type", "urn:ietf:params:oauth:grant-type:device_code"),
                    ("device_code", device_code),
                ])
                .send()
                .await?;

            if resp.status().is_success() {
                break Ok(resp.json::<MsTokenResponse>().await?);
            }

            let err_json: serde_json::Value = resp.json().await.unwrap_or_default();
            match err_json["error"].as_str() {
                Some("authorization_pending") => {
                    tokio::select! {
                        _ = token.cancelled() => break Err(LauncherError::Cancelled),
                        _ = tokio::time::sleep(std::time::Duration::from_secs(poll_secs)) => {},
                    }
                }
                Some("slow_down") => {
                    poll_secs = (poll_secs + 5).min(30);
                    tokio::select! {
                        _ = token.cancelled() => break Err(LauncherError::Cancelled),
                        _ = tokio::time::sleep(std::time::Duration::from_secs(poll_secs)) => {},
                    }
                }
                Some("access_denied") => {
                    break Err(LauncherError::Auth(
                        "Microsoft sign-in aapne decline kar diya.".into(),
                    ));
                }
                Some("expired_token") => {
                    break Err(LauncherError::Auth(
                        "Device code expire ho gaya. Naya code generate karo.".into(),
                    ));
                }
                Some("invalid_client") | Some("unauthorized_client") => {
                    break Err(LauncherError::Auth(
                        "Azure Entra Client ID public client device-code flow ke liye configured nahi hai.".into(),
                    ));
                }
                Some(code) => {
                    break Err(LauncherError::Auth(format!(
                        "Microsoft OAuth error: {code}"
                    )));
                }
                None => {
                    break Err(LauncherError::Auth(
                        "Unexpected error during Microsoft sign-in.".into(),
                    ));
                }
            }
        };

        if let Ok(mut guard) = self.login_cancel.lock() {
            *guard = None;
        }
        let ms_token = ms_token_res?;

        let refresh_token = ms_token.refresh_token.ok_or_else(|| {
            LauncherError::Auth(
                "Microsoft did not return a refresh token. Ensure offline_access scope is enabled."
                    .into(),
            )
        })?;

        self.exchange_and_store_account(&ms_token.access_token, &refresh_token)
            .await
    }

    async fn exchange_and_store_account(
        &self,
        ms_access_token: &str,
        ms_refresh_token: &str,
    ) -> Result<AccountSummary> {
        // 1. Xbox Live authentication
        let xbl_body = serde_json::json!({
            "Properties": {
                "AuthMethod": "RPS",
                "SiteName": "user.auth.xboxlive.com",
                "RpsTicket": format!("d={ms_access_token}")
            },
            "RelyingParty": "http://auth.xboxlive.com",
            "TokenType": "JWT"
        });
        let xbl_resp = self
            .client
            .post(XBL_AUTH_URL)
            .json(&xbl_body)
            .send()
            .await?;
        if !xbl_resp.status().is_success() {
            return Err(LauncherError::Auth(format!(
                "Xbox Live authentication failed (HTTP {})",
                xbl_resp.status().as_u16()
            )));
        }
        let xbl: XboxAuthResponse = xbl_resp.json().await?;
        let user_hash = xbl
            .display_claims
            .xui
            .first()
            .map(|c| c.uhs.clone())
            .ok_or_else(|| LauncherError::Auth("Missing Xbox Live user hash (uhs)".into()))?;

        // 2. XSTS authorization
        let xsts_body = serde_json::json!({
            "Properties": {
                "SandboxId": "RETAIL",
                "UserTokens": [xbl.token]
            },
            "RelyingParty": "rp://api.minecraftservices.com/",
            "TokenType": "JWT"
        });
        let xsts_resp = self
            .client
            .post(XSTS_AUTH_URL)
            .json(&xsts_body)
            .send()
            .await?;
        if !xsts_resp.status().is_success() {
            let err_json: serde_json::Value = xsts_resp.json().await.unwrap_or_default();
            let xerr = err_json["XErr"].as_u64();
            return Err(LauncherError::Auth(map_xsts_error(xerr).into()));
        }
        let xsts: XboxAuthResponse = xsts_resp.json().await?;
        let xuid = xsts.display_claims.xui.first().and_then(|c| c.xid.clone());

        // 3. Minecraft Services login with Xbox token
        let mc_body = serde_json::json!({
            "identityToken": format!("XBL3.0 x={user_hash};{}", xsts.token)
        });
        let mc_resp = self.client.post(MC_LOGIN_URL).json(&mc_body).send().await?;
        if !mc_resp.status().is_success() {
            return Err(LauncherError::Auth(format!(
                "Minecraft Services login failed (HTTP {})",
                mc_resp.status().as_u16()
            )));
        }
        let mc_login: McLoginResponse = mc_resp.json().await?;

        // 4. Verify Minecraft Java Edition entitlement (NEVER bypass ownership check!)
        let ent_resp = self
            .client
            .get(MC_ENTITLEMENTS_URL)
            .bearer_auth(&mc_login.access_token)
            .send()
            .await?;
        if !ent_resp.status().is_success() {
            return Err(LauncherError::Auth(
                "Failed to verify Minecraft game ownership entitlement.".into(),
            ));
        }
        let entitlements: McEntitlementsResponse = ent_resp.json().await?;
        let owns_minecraft = entitlements
            .items
            .iter()
            .any(|i| i.name == "product_minecraft" || i.name == "game_minecraft");
        if !owns_minecraft {
            return Err(LauncherError::Auth(
                "This Microsoft account does not own Minecraft: Java Edition.".into(),
            ));
        }

        // 5. Retrieve Minecraft profile (UUID, username, skin, cape)
        let profile_resp = self
            .client
            .get(MC_PROFILE_URL)
            .bearer_auth(&mc_login.access_token)
            .send()
            .await?;
        if !profile_resp.status().is_success() {
            return Err(LauncherError::Auth(
                "Failed to load Minecraft profile. Ensure you have launched Minecraft at least once to set a gamer tag.".into(),
            ));
        }
        let profile: McProfileResponse = profile_resp.json().await?;

        let expires_at =
            (Utc::now() + Duration::seconds(mc_login.expires_in.max(60) - 60)).to_rfc3339();
        let creds = StoredCredentials {
            ms_refresh_token: ms_refresh_token.to_string(),
            mc_access_token: mc_login.access_token,
            expires_at: expires_at.clone(),
            xuid,
        };
        self.secure_storage.set_secret(
            &Self::cred_key(&profile.id),
            &serde_json::to_string(&creds)?,
        )?;

        let skin_url = profile
            .skins
            .as_ref()
            .and_then(|s| {
                s.iter()
                    .find(|x| x.state.as_deref() == Some("ACTIVE"))
                    .or(s.first())
            })
            .map(|s| s.url.clone());
        let cape_url = profile
            .capes
            .as_ref()
            .and_then(|c| {
                c.iter()
                    .find(|x| x.state.as_deref() == Some("ACTIVE"))
                    .or(c.first())
            })
            .map(|c| c.url.clone());

        let now = Utc::now().to_rfc3339();
        let account_id = Uuid::new_v4().to_string();

        self.db.with_conn_mut(|conn| {
            let tx = conn.transaction()?;
            tx.execute("UPDATE accounts SET is_active = 0", [])?;
            tx.execute(
                "INSERT INTO accounts (id, uuid, username, skin_url, cape_url, is_active,
                 entitlement_verified, expires_at, created_at, updated_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, 1, 1, ?6, ?7, ?7)
                 ON CONFLICT(uuid) DO UPDATE SET
                    username = excluded.username,
                    skin_url = excluded.skin_url,
                    cape_url = excluded.cape_url,
                    is_active = 1,
                    entitlement_verified = 1,
                    expires_at = excluded.expires_at,
                    updated_at = excluded.updated_at",
                params![
                    account_id,
                    profile.id,
                    profile.name,
                    skin_url,
                    cape_url,
                    expires_at,
                    now
                ],
            )?;
            tx.commit()?;
            Ok(())
        })?;

        self.list_accounts()?
            .into_iter()
            .find(|a| a.uuid == profile.id)
            .ok_or_else(|| {
                LauncherError::Internal("Account saved but could not be read back".into())
            })
    }

    /// Refreshes the active session using the stored refresh token.
    pub async fn refresh_account(&self, account_id: &str) -> Result<AccountSummary> {
        let existing = self
            .list_accounts()?
            .into_iter()
            .find(|a| a.id == account_id)
            .ok_or_else(|| LauncherError::NotFound("Account not found".into()))?;
        if !existing.entitlement_verified {
            return Ok(existing);
        }

        let client_id = self.get_client_id().ok_or_else(|| {
            LauncherError::ConfigRequired("Microsoft OAuth Client ID is not configured.".into())
        })?;
        let uuid = existing.uuid;

        let raw = self
            .secure_storage
            .get_secret(&Self::cred_key(&uuid))?
            .ok_or_else(|| {
                LauncherError::Auth("No stored session credentials. Please sign in again.".into())
            })?;
        let creds: StoredCredentials = serde_json::from_str(&raw)?;

        let resp = self
            .client
            .post(MS_TOKEN_URL)
            .form(&[
                ("client_id", client_id.as_str()),
                ("grant_type", "refresh_token"),
                ("refresh_token", creds.ms_refresh_token.as_str()),
                ("scope", MS_SCOPE),
            ])
            .send()
            .await?;

        if !resp.status().is_success() {
            return Err(LauncherError::Auth(
                "Session refresh failed. Please sign in again.".into(),
            ));
        }
        let ms_token: MsTokenResponse = resp.json().await?;
        let new_refresh = ms_token.refresh_token.unwrap_or(creds.ms_refresh_token);
        self.exchange_and_store_account(&ms_token.access_token, &new_refresh)
            .await
    }

    /// Creates a local offline player profile for singleplayer & LAN worlds without bypassing
    /// Microsoft entitlement checks (marked `entitlement_verified = false`, `user_type = "legacy"`).
    pub fn create_offline_account(&self, username: &str) -> Result<AccountSummary> {
        let trimmed = username.trim();
        if trimmed.len() < 3
            || trimmed.len() > 16
            || !trimmed
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || c == '_')
        {
            return Err(LauncherError::Validation(
                "Player name 3 se 16 characters ka hona chahiye (letters, numbers, underscore)."
                    .into(),
            ));
        }

        use sha2::{Digest, Sha256};
        let mut hasher = Sha256::new();
        hasher.update(format!("OfflinePlayer:{trimmed}").as_bytes());
        let digest = hasher.finalize();
        let mut bytes = [0u8; 16];
        bytes.copy_from_slice(&digest[..16]);
        bytes[6] = (bytes[6] & 0x0f) | 0x30;
        bytes[8] = (bytes[8] & 0x3f) | 0x80;
        let offline_uuid: String = bytes.iter().map(|b| format!("{b:02x}")).collect();

        let now = Utc::now().to_rfc3339();
        let account_id = Uuid::new_v4().to_string();

        self.db.with_conn_mut(|conn| {
            let tx = conn.transaction()?;
            tx.execute("UPDATE accounts SET is_active = 0", [])?;
            tx.execute(
                "INSERT INTO accounts (id, uuid, username, skin_url, cape_url, is_active,
                 entitlement_verified, expires_at, created_at, updated_at)
                 VALUES (?1, ?2, ?3, NULL, NULL, 1, 0, NULL, ?4, ?4)
                 ON CONFLICT(uuid) DO UPDATE SET
                    username = excluded.username,
                    is_active = 1,
                    entitlement_verified = 0,
                    updated_at = excluded.updated_at",
                params![account_id, offline_uuid, trimmed, now],
            )?;
            tx.commit()?;
            Ok(())
        })?;

        self.list_accounts()?
            .into_iter()
            .find(|a| a.uuid == offline_uuid)
            .ok_or_else(|| {
                LauncherError::Internal("Offline account saved but could not be read back".into())
            })
    }

    /// Resolves a verified backend-only session for launching Minecraft.
    /// Supports both Microsoft OAuth (`msa`) accounts and Local/Offline (`legacy`) players.
    pub async fn resolve_launch_session(&self) -> Result<LaunchAuthSession> {
        let active = self
            .list_accounts()?
            .into_iter()
            .find(|a| a.is_active)
            .ok_or_else(|| {
                LauncherError::Auth(
                    "Koi active account nahi hai. Accounts mein sign in karo ya Local Player add karo."
                        .into(),
                )
            })?;

        if !active.entitlement_verified {
            return Ok(LaunchAuthSession {
                username: active.username,
                uuid: active.uuid.replace('-', ""),
                access_token: "0".into(),
                xuid: Some("0".into()),
                user_type: "legacy".into(),
            });
        }

        let summary = if active.session_expired {
            self.refresh_account(&active.id).await?
        } else {
            active
        };

        let raw = self
            .secure_storage
            .get_secret(&Self::cred_key(&summary.uuid))?
            .ok_or_else(|| {
                LauncherError::Auth("Stored session token missing. Please sign in again.".into())
            })?;
        let creds: StoredCredentials = serde_json::from_str(&raw)?;

        Ok(LaunchAuthSession {
            username: summary.username,
            uuid: summary.uuid.replace('-', ""),
            access_token: creds.mc_access_token,
            xuid: creds.xuid,
            user_type: "msa".into(),
        })
    }

    /// Uploads a 64x64 PNG skin directly to the active Microsoft account's Mojang profile.
    pub async fn upload_mojang_skin(
        &self,
        png_bytes: Vec<u8>,
        variant: &str,
    ) -> Result<AccountSummary> {
        let session = self.resolve_launch_session().await?;
        if session.user_type != "msa" {
            return Err(LauncherError::Auth(
                "Official Mojang skin upload requires a Microsoft account (Cracked skins apply locally via Resource Pack).".into(),
            ));
        }

        let norm_variant = if variant.eq_ignore_ascii_case("slim") {
            "slim"
        } else {
            "classic"
        };
        let part = reqwest::multipart::Part::bytes(png_bytes)
            .file_name("skin.png")
            .mime_str("image/png")
            .map_err(|e| LauncherError::Internal(format!("Invalid MIME type: {e}")))?;
        let form = reqwest::multipart::Form::new()
            .text("variant", norm_variant.to_string())
            .part("file", part);

        let resp = self
            .client
            .post("https://api.minecraftservices.com/minecraft/profile/skins")
            .bearer_auth(&session.access_token)
            .multipart(form)
            .send()
            .await?;

        if !resp.status().is_success() {
            let status = resp.status().as_u16();
            let text = resp.text().await.unwrap_or_default();
            return Err(LauncherError::Api {
                status,
                message: format!("Mojang skin upload failed: {text}"),
            });
        }

        let profile: McProfileResponse = resp.json().await?;
        let skin_url = profile
            .skins
            .as_ref()
            .and_then(|s| {
                s.iter()
                    .find(|x| x.state.as_deref() == Some("ACTIVE"))
                    .or(s.first())
            })
            .map(|s| s.url.clone());

        self.db.with_conn(|conn| {
            conn.execute(
                "UPDATE accounts SET skin_url = ?1, updated_at = ?2 WHERE uuid = ?3",
                params![skin_url, Utc::now().to_rfc3339(), profile.id],
            )?;
            Ok(())
        })?;

        self.list_accounts()?
            .into_iter()
            .find(|a| a.uuid == profile.id)
            .ok_or_else(|| LauncherError::NotFound("Updated account not found".into()))
    }

    fn cred_key(uuid: &str) -> String {
        format!("mc_creds_{uuid}")
    }
}

pub fn map_xsts_error(xerr: Option<u64>) -> &'static str {
    match xerr {
        Some(2148916233) => "This Microsoft account does not have an Xbox profile yet. Create one at xbox.com and retry.",
        Some(2148916235) => "Xbox Live is not available in your region.",
        Some(2148916236) | Some(2148916237) => "Account requires adult verification on Xbox.com.",
        Some(2148916238) => "Child account must be added to a Microsoft Family before signing in.",
        _ => "Xbox XSTS authorization failed.",
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::modules::launcher_core::LauncherPaths;
    use tempfile::tempdir;

    #[test]
    fn maps_all_known_xsts_error_codes() {
        assert!(map_xsts_error(Some(2148916233)).contains("Xbox profile"));
        assert!(map_xsts_error(Some(2148916235)).contains("region"));
        assert!(map_xsts_error(Some(2148916236)).contains("adult"));
        assert!(map_xsts_error(Some(2148916238)).contains("Family"));
        assert!(map_xsts_error(None).contains("failed"));
    }

    #[test]
    fn validates_client_id_guid_and_never_exposes_tokens() {
        let dir = tempdir().unwrap();
        let paths = LauncherPaths::from_root(dir.path().to_path_buf()).unwrap();
        let db = Database::open(&paths.database).unwrap();
        let storage = std::sync::Arc::new(SecureStorage::new(paths.keystore));
        let auth = AuthenticationManager::new(reqwest::Client::new(), db, storage);

        assert!(auth.set_client_id("not-a-guid").is_err());
        assert!(auth
            .set_client_id("123e4567-e89b-12d3-a456-426614174000")
            .is_ok());
        assert!(auth.get_client_id().is_some());

        let offline = auth.create_offline_account("Steve_01").unwrap();
        assert_eq!(offline.username, "Steve_01");
        assert_eq!(offline.account_type, "cracked");
        assert!(!offline.entitlement_verified);
        assert!(!offline.session_expired);
        assert_eq!(offline.uuid.len(), 32);

        let summary = AccountSummary {
            id: "a1".into(),
            uuid: "u1".into(),
            username: "Steve".into(),
            account_type: "microsoft".into(),
            skin_url: None,
            cape_url: None,
            is_active: true,
            entitlement_verified: true,
            expires_at: None,
            session_expired: false,
            created_at: String::new(),
        };
        let json = serde_json::to_string(&summary).unwrap();
        assert!(!json.contains("access_token"));
        assert!(!json.contains("refresh_token"));
    }
}
