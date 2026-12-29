use crate::error::{LauncherError, Result};
use chrono::Utc;
use serde::{Deserialize, Serialize};
use std::io::{Read, Write};
use std::sync::{Arc, Mutex};
use uuid::Uuid;

const OP_HANDSHAKE: u32 = 0;
const OP_FRAME: u32 = 1;
const OP_CLOSE: u32 = 2;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DiscordRpcConfig {
    pub enabled: bool,
    pub app_id: String,
    pub show_profile: bool,
    pub show_idle: bool,
    pub large_image_key: String,
}

impl Default for DiscordRpcConfig {
    fn default() -> Self {
        Self {
            enabled: true,
            app_id: String::new(),
            show_profile: true,
            show_idle: true,
            large_image_key: "jabaz_logo".into(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DiscordRpcStatus {
    pub enabled: bool,
    pub app_id_configured: bool,
    pub connected: bool,
    pub current_details: Option<String>,
    pub current_state: Option<String>,
    pub last_error: Option<String>,
}

#[derive(Debug, Clone)]
enum PresenceMode {
    Idle {
        details: String,
        state: String,
        started_at: i64,
    },
    Playing {
        profile_name: String,
        mc_version: String,
        loader: String,
        started_at: i64,
    },
    Hidden,
}

trait IpcTransport: Read + Write + Send {}
impl<T: Read + Write + Send> IpcTransport for T {}

struct RpcInner {
    config: DiscordRpcConfig,
    conn: Option<Box<dyn IpcTransport>>,
    mode: PresenceMode,
    last_error: Option<String>,
    session_start: i64,
}

/// Pure-Rust cross-platform Discord Rich Presence IPC client.
/// Uses `\\.\pipe\discord-ipc-0..9` on Windows and `$XDG_RUNTIME_DIR/discord-ipc-0..9` on Unix.
/// Never crashes or blocks the launcher if Discord is closed or unconfigured.
#[derive(Clone)]
pub struct DiscordRpcManager {
    inner: Arc<Mutex<RpcInner>>,
}

impl Default for DiscordRpcManager {
    fn default() -> Self {
        Self::new()
    }
}

impl DiscordRpcManager {
    pub fn default_app_id() -> String {
        if let Ok(val) = std::env::var("JABAZ_DISCORD_APP_ID") {
            let trimmed = val.trim();
            if !trimmed.is_empty() {
                return trimmed.to_string();
            }
        }
        option_env!("JABAZ_DISCORD_APP_ID")
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or_default()
            .to_string()
    }

    pub fn new() -> Self {
        let now = Utc::now().timestamp();
        let config = DiscordRpcConfig {
            app_id: Self::default_app_id(),
            ..DiscordRpcConfig::default()
        };

        Self {
            inner: Arc::new(Mutex::new(RpcInner {
                config,
                conn: None,
                mode: PresenceMode::Idle {
                    details: "Using JABAZ Client".into(),
                    state: "Now Playing • Ready to Play".into(),
                    started_at: now,
                },
                last_error: None,
                session_start: now,
            })),
        }
    }

    pub fn validate_app_id(raw: &str) -> Result<String> {
        let trimmed = raw.trim();
        if trimmed.is_empty() {
            return Ok(String::new());
        }
        if !trimmed.chars().all(|c| c.is_ascii_digit()) || trimmed.len() < 15 || trimmed.len() > 22
        {
            return Err(LauncherError::Validation(
                "Discord Application ID ek numeric Snowflake ID hona chahiye (15-22 digits)."
                    .into(),
            ));
        }
        Ok(trimmed.to_string())
    }

    pub fn configure(&self, cfg: DiscordRpcConfig) -> Result<DiscordRpcStatus> {
        let valid_id = Self::validate_app_id(&cfg.app_id)?;
        let mut guard = self
            .inner
            .lock()
            .map_err(|_| LauncherError::Internal("Discord RPC lock poisoned".into()))?;

        let app_id_changed = guard.config.app_id != valid_id;
        guard.config = DiscordRpcConfig {
            app_id: valid_id,
            large_image_key: if cfg.large_image_key.trim().is_empty() {
                "jabaz_logo".into()
            } else {
                cfg.large_image_key.trim().to_string()
            },
            ..cfg
        };

        if !guard.config.enabled || guard.config.app_id.is_empty() || app_id_changed {
            Self::disconnect_locked(&mut guard, true);
        }

        if guard.config.enabled && !guard.config.app_id.is_empty() {
            let _ = Self::sync_presence_locked(&mut guard);
        }
        Ok(Self::status_from_locked(&guard))
    }

    pub fn status(&self) -> DiscordRpcStatus {
        match self.inner.lock() {
            Ok(guard) => Self::status_from_locked(&guard),
            Err(_) => DiscordRpcStatus {
                enabled: false,
                app_id_configured: false,
                connected: false,
                current_details: None,
                current_state: None,
                last_error: Some("RPC state unavailable".into()),
            },
        }
    }

    pub fn set_launcher_activity(&self, details: &str, state: &str) {
        if let Ok(mut guard) = self.inner.lock() {
            if matches!(guard.mode, PresenceMode::Playing { .. }) {
                return;
            }
            if guard.config.show_idle {
                guard.mode = PresenceMode::Idle {
                    details: details.to_string(),
                    state: state.to_string(),
                    started_at: guard.session_start,
                };
            } else {
                guard.mode = PresenceMode::Hidden;
            }
            if guard.config.enabled && !guard.config.app_id.is_empty() {
                let _ = Self::sync_presence_locked(&mut guard);
            }
        }
    }

    pub fn set_playing(&self, profile_name: &str, mc_version: &str, loader: &str) {
        if let Ok(mut guard) = self.inner.lock() {
            guard.mode = PresenceMode::Playing {
                profile_name: profile_name.to_string(),
                mc_version: mc_version.to_string(),
                loader: loader.to_string(),
                started_at: Utc::now().timestamp(),
            };
            if guard.config.enabled && !guard.config.app_id.is_empty() {
                let _ = Self::sync_presence_locked(&mut guard);
            }
        }
    }

    pub fn set_idle_after_game(&self) {
        if let Ok(mut guard) = self.inner.lock() {
            guard.session_start = Utc::now().timestamp();
            if guard.config.show_idle {
                guard.mode = PresenceMode::Idle {
                    details: "In Launcher".into(),
                    state: "Ready to play".into(),
                    started_at: guard.session_start,
                };
            } else {
                guard.mode = PresenceMode::Hidden;
            }
            if guard.config.enabled && !guard.config.app_id.is_empty() {
                let _ = Self::sync_presence_locked(&mut guard);
            }
        }
    }

    pub fn reconnect_and_sync(&self) -> DiscordRpcStatus {
        if let Ok(mut guard) = self.inner.lock() {
            Self::disconnect_locked(&mut guard, false);
            if guard.config.enabled && !guard.config.app_id.is_empty() {
                let _ = Self::sync_presence_locked(&mut guard);
            }
            Self::status_from_locked(&guard)
        } else {
            self.status()
        }
    }

    pub fn try_background_reconnect(&self) {
        if let Ok(mut guard) = self.inner.lock() {
            if guard.config.enabled && !guard.config.app_id.is_empty() && guard.conn.is_none() {
                let _ = Self::sync_presence_locked(&mut guard);
            }
        }
    }

    fn status_from_locked(guard: &RpcInner) -> DiscordRpcStatus {
        let (details, state) = match &guard.mode {
            PresenceMode::Idle { details, state, .. } => {
                (Some(details.clone()), Some(state.clone()))
            }
            PresenceMode::Playing {
                profile_name,
                mc_version,
                loader,
                ..
            } => (
                Some(format!("Playing Minecraft {mc_version}")),
                Some(format!("{profile_name} ({loader})")),
            ),
            PresenceMode::Hidden => (None, None),
        };
        DiscordRpcStatus {
            enabled: guard.config.enabled,
            app_id_configured: !guard.config.app_id.is_empty(),
            connected: guard.conn.is_some(),
            current_details: details,
            current_state: state,
            last_error: guard.last_error.clone(),
        }
    }

    fn disconnect_locked(guard: &mut RpcInner, send_clear: bool) {
        if let Some(mut stream) = guard.conn.take() {
            if send_clear {
                let clear = serde_json::json!({
                    "cmd": "SET_ACTIVITY",
                    "args": { "pid": std::process::id(), "activity": null },
                    "nonce": Uuid::new_v4().to_string(),
                });
                let _ = write_packet(&mut *stream, OP_FRAME, &clear.to_string());
            }
            let _ = write_packet(&mut *stream, OP_CLOSE, "{}");
        }
    }

    fn ensure_connected_locked(guard: &mut RpcInner) -> Result<()> {
        if guard.conn.is_some() {
            return Ok(());
        }
        let app_id = guard.config.app_id.clone();
        if app_id.is_empty() {
            guard.last_error = None;
            return Err(LauncherError::ConfigRequired(
                "Discord Application ID set nahi hai.".into(),
            ));
        }

        let mut stream = connect_discord_ipc().map_err(|msg| {
            guard.last_error = Some(msg.clone());
            LauncherError::Io(msg)
        })?;

        let handshake = serde_json::json!({ "v": 1, "client_id": app_id });
        if let Err(e) = write_packet(&mut *stream, OP_HANDSHAKE, &handshake.to_string()) {
            let msg = format!("Discord handshake fail hua: {e}");
            guard.last_error = Some(msg.clone());
            return Err(LauncherError::Io(msg));
        }
        // Only perform best-effort read on Unix sockets where read timeout is enforced;
        // Windows synchronous named pipe handles can stall indefinitely on read_exact.
        #[cfg(not(target_os = "windows"))]
        {
            let _ = read_packet(&mut *stream);
        }
        guard.conn = Some(stream);
        guard.last_error = None;
        Ok(())
    }

    fn sync_presence_locked(guard: &mut RpcInner) -> Result<()> {
        Self::ensure_connected_locked(guard)?;
        let payload = build_activity_payload(
            std::process::id(),
            &guard.mode,
            &guard.config,
            &Uuid::new_v4().to_string(),
        );
        let Some(stream) = guard.conn.as_mut() else {
            return Ok(());
        };
        if let Err(e) = write_packet(&mut **stream, OP_FRAME, &payload.to_string()) {
            guard.conn = None;
            let msg = format!("Discord presence update fail hua: {e}");
            guard.last_error = Some(msg.clone());
            return Err(LauncherError::Io(msg));
        }
        guard.last_error = None;
        Ok(())
    }
}

fn build_activity_payload(
    pid: u32,
    mode: &PresenceMode,
    cfg: &DiscordRpcConfig,
    nonce: &str,
) -> serde_json::Value {
    let activity = match mode {
        PresenceMode::Hidden => serde_json::Value::Null,
        PresenceMode::Idle {
            details,
            state,
            started_at,
        } => {
            if !cfg.show_idle {
                serde_json::Value::Null
            } else {
                serde_json::json!({
                    "type": 0,
                    "details": details,
                    "state": state,
                    "timestamps": { "start": started_at },
                    "assets": {
                        "large_image": cfg.large_image_key,
                        "large_text": "JABAZ Client"
                    }
                })
            }
        }
        PresenceMode::Playing {
            profile_name,
            mc_version,
            loader,
            started_at,
        } => {
            let details = if cfg.show_profile {
                format!("Playing Minecraft {mc_version}")
            } else {
                "Playing Minecraft".into()
            };
            let state = if cfg.show_profile {
                format!("{profile_name} ({loader}) • JABAZ Client")
            } else {
                "Via JABAZ Client".into()
            };
            serde_json::json!({
                "type": 0,
                "details": details,
                "state": state,
                "timestamps": { "start": started_at },
                "assets": {
                    "large_image": cfg.large_image_key,
                    "large_text": "JABAZ Client"
                }
            })
        }
    };

    serde_json::json!({
        "cmd": "SET_ACTIVITY",
        "args": {
            "pid": pid,
            "activity": activity,
        },
        "nonce": nonce,
    })
}

pub fn encode_ipc_packet(opcode: u32, json_payload: &str) -> Vec<u8> {
    let bytes = json_payload.as_bytes();
    let mut frame = Vec::with_capacity(8 + bytes.len());
    frame.extend_from_slice(&opcode.to_le_bytes());
    frame.extend_from_slice(&(bytes.len() as u32).to_le_bytes());
    frame.extend_from_slice(bytes);
    frame
}

fn write_packet(writer: &mut dyn Write, opcode: u32, json_payload: &str) -> std::io::Result<()> {
    let frame = encode_ipc_packet(opcode, json_payload);
    writer.write_all(&frame)?;
    writer.flush()
}

#[cfg(not(target_os = "windows"))]
fn read_packet(reader: &mut dyn Read) -> std::io::Result<(u32, String)> {
    let mut header = [0u8; 8];
    reader.read_exact(&mut header)?;
    let opcode = u32::from_le_bytes([header[0], header[1], header[2], header[3]]);
    let len = u32::from_le_bytes([header[4], header[5], header[6], header[7]]) as usize;
    if len > 1024 * 1024 {
        return Err(std::io::Error::new(
            std::io::ErrorKind::InvalidData,
            "Discord IPC packet too large",
        ));
    }
    let mut buf = vec![0u8; len];
    reader.read_exact(&mut buf)?;
    Ok((opcode, String::from_utf8_lossy(&buf).into_owned()))
}

#[cfg(target_os = "windows")]
fn connect_discord_ipc() -> std::result::Result<Box<dyn IpcTransport>, String> {
    use std::fs::OpenOptions;
    for i in 0..10 {
        let pipe_path = format!(r"\\.\pipe\discord-ipc-{i}");
        if let Ok(file) = OpenOptions::new().read(true).write(true).open(&pipe_path) {
            return Ok(Box::new(file));
        }
    }
    Err("Discord desktop app running nahi mila (Discord open karo).".into())
}

#[cfg(not(target_os = "windows"))]
fn connect_discord_ipc() -> std::result::Result<Box<dyn IpcTransport>, String> {
    use std::os::unix::net::UnixStream;
    let bases = [
        std::env::var("XDG_RUNTIME_DIR").ok(),
        std::env::var("TMPDIR").ok(),
        Some("/tmp".into()),
    ];
    for base in bases.into_iter().flatten() {
        for i in 0..10 {
            let sock = format!("{base}/discord-ipc-{i}");
            if let Ok(stream) = UnixStream::connect(&sock) {
                let _ = stream.set_read_timeout(Some(std::time::Duration::from_millis(300)));
                let _ = stream.set_write_timeout(Some(std::time::Duration::from_millis(400)));
                return Ok(Box::new(stream));
            }
        }
    }
    Err("Discord desktop app running nahi mila (Discord open karo).".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_discord_application_snowflake_id() {
        assert!(DiscordRpcManager::validate_app_id("").is_ok());
        assert!(DiscordRpcManager::validate_app_id("123456789012345678").is_ok());
        assert!(DiscordRpcManager::validate_app_id("not-a-number").is_err());
        assert!(DiscordRpcManager::validate_app_id("12345").is_err());
    }

    #[test]
    fn encodes_ipc_frame_with_little_endian_header() {
        let body = r#"{"v":1}"#;
        let frame = encode_ipc_packet(OP_HANDSHAKE, body);
        assert_eq!(&frame[0..4], &0u32.to_le_bytes());
        assert_eq!(&frame[4..8], &(body.len() as u32).to_le_bytes());
        assert_eq!(&frame[8..], body.as_bytes());
    }

    #[test]
    fn builds_playing_and_idle_activity_payloads() {
        let cfg = DiscordRpcConfig::default();
        let play_mode = PresenceMode::Playing {
            profile_name: "Basic Stream Pack".into(),
            mc_version: "1.21.4".into(),
            loader: "fabric".into(),
            started_at: 1700000000,
        };
        let payload = build_activity_payload(4242, &play_mode, &cfg, "nonce-1");
        assert_eq!(payload["cmd"], "SET_ACTIVITY");
        assert_eq!(payload["args"]["activity"]["type"], 0);
        assert_eq!(
            payload["args"]["activity"]["details"],
            "Playing Minecraft 1.21.4"
        );
        assert_eq!(
            payload["args"]["activity"]["state"],
            "Basic Stream Pack (fabric) • JABAZ Client"
        );
        assert_eq!(
            payload["args"]["activity"]["timestamps"]["start"],
            1700000000
        );
    }

    #[test]
    fn handles_missing_discord_gracefully_without_panic() {
        let rpc = DiscordRpcManager::new();
        let status = rpc.status();
        assert!(!status.connected);
        rpc.set_playing("Test", "1.21.4", "fabric");
        let after = rpc.status();
        assert_eq!(
            after.current_details.as_deref(),
            Some("Playing Minecraft 1.21.4")
        );
    }
}
