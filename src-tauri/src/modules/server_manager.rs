use crate::error::{LauncherError, Result};
use crate::modules::database::Database;
use chrono::Utc;
use rusqlite::params;
use serde::{Deserialize, Serialize};
use std::io::{Read, Write};
use std::net::{TcpStream, ToSocketAddrs};
use std::time::{Duration, Instant};
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ServerEntry {
    pub id: String,
    pub profile_id: Option<String>,
    pub name: String,
    pub address: String,
    pub port: u16,
    pub favorite: bool,
    pub icon_base64: Option<String>,
    pub last_joined_at: Option<String>,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ServerPingResult {
    pub online: bool,
    pub latency_ms: Option<u64>,
    pub motd: Option<String>,
    pub version_name: Option<String>,
    pub players_online: Option<u64>,
    pub players_max: Option<u64>,
    pub favicon: Option<String>,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CreateServerInput {
    pub profile_id: Option<String>,
    pub name: String,
    pub address: String,
    pub port: Option<u16>,
    pub favorite: Option<bool>,
}

#[derive(Clone)]
pub struct ServerManager {
    db: Database,
}

impl ServerManager {
    pub fn new(db: Database) -> Self {
        Self { db }
    }

    pub fn list_servers(&self) -> Result<Vec<ServerEntry>> {
        self.db.with_conn(|conn| {
            let mut stmt = conn.prepare(
                "SELECT id, profile_id, name, address, port, favorite, icon_base64, last_joined_at, created_at
                 FROM server_entries ORDER BY favorite DESC, name ASC",
            )?;
            let rows = stmt
                .query_map([], |r| {
                    Ok(ServerEntry {
                        id: r.get(0)?,
                        profile_id: r.get(1)?,
                        name: r.get(2)?,
                        address: r.get(3)?,
                        port: r.get::<_, i64>(4)?.clamp(1, 65535) as u16,
                        favorite: r.get::<_, i64>(5)? != 0,
                        icon_base64: r.get(6)?,
                        last_joined_at: r.get(7)?,
                        created_at: r.get(8)?,
                    })
                })?
                .collect::<std::result::Result<Vec<_>, _>>()?;
            Ok(rows)
        })
    }

    pub fn add_server(&self, input: CreateServerInput) -> Result<ServerEntry> {
        let name = input.name.trim();
        let addr = input.address.trim();
        if name.is_empty() || addr.is_empty() {
            return Err(LauncherError::Validation(
                "Server name and address are required.".into(),
            ));
        }
        let (clean_host, parsed_port) = if let Some((h, p)) = addr.rsplit_once(':') {
            match p.parse::<u16>() {
                Ok(num) => (h.to_string(), num),
                Err(_) => (addr.to_string(), input.port.unwrap_or(25565)),
            }
        } else {
            (addr.to_string(), input.port.unwrap_or(25565))
        };

        let entry = ServerEntry {
            id: Uuid::new_v4().to_string(),
            profile_id: input.profile_id,
            name: name.to_string(),
            address: clean_host,
            port: parsed_port,
            favorite: input.favorite.unwrap_or(false),
            icon_base64: None,
            last_joined_at: None,
            created_at: Utc::now().to_rfc3339(),
        };

        self.db.with_conn(|conn| {
            conn.execute(
                "INSERT INTO server_entries (id, profile_id, name, address, port, favorite,
                 icon_base64, last_joined_at, created_at)
                 VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9)",
                params![
                    entry.id,
                    entry.profile_id,
                    entry.name,
                    entry.address,
                    entry.port as i64,
                    if entry.favorite { 1 } else { 0 },
                    entry.icon_base64,
                    entry.last_joined_at,
                    entry.created_at,
                ],
            )?;
            Ok(())
        })?;
        Ok(entry)
    }

    pub fn update_server(
        &self,
        id: &str,
        name: &str,
        address: &str,
        port: u16,
        favorite: bool,
    ) -> Result<()> {
        self.db.with_conn(|conn| {
            let changed = conn.execute(
                "UPDATE server_entries SET name=?1, address=?2, port=?3, favorite=?4 WHERE id=?5",
                params![
                    name.trim(),
                    address.trim(),
                    port as i64,
                    if favorite { 1 } else { 0 },
                    id
                ],
            )?;
            if changed == 0 {
                return Err(LauncherError::NotFound("Server entry not found".into()));
            }
            Ok(())
        })
    }

    pub fn toggle_favorite(&self, id: &str, favorite: bool) -> Result<()> {
        self.db.with_conn(|conn| {
            conn.execute(
                "UPDATE server_entries SET favorite=?1 WHERE id=?2",
                params![if favorite { 1 } else { 0 }, id],
            )?;
            Ok(())
        })
    }

    pub fn mark_joined(&self, id: &str) -> Result<()> {
        self.db.with_conn(|conn| {
            conn.execute(
                "UPDATE server_entries SET last_joined_at=?1 WHERE id=?2",
                params![Utc::now().to_rfc3339(), id],
            )?;
            Ok(())
        })
    }

    pub fn delete_server(&self, id: &str) -> Result<()> {
        self.db.with_conn(|conn| {
            conn.execute("DELETE FROM server_entries WHERE id=?1", params![id])?;
            Ok(())
        })
    }

    pub fn export_json(&self) -> Result<String> {
        Ok(serde_json::to_string_pretty(&self.list_servers()?)?)
    }

    pub fn import_json(&self, raw: &str) -> Result<usize> {
        let items: Vec<CreateServerInput> = serde_json::from_str(raw)?;
        let mut count = 0;
        for item in items {
            if self.add_server(item).is_ok() {
                count += 1;
            }
        }
        Ok(count)
    }

    /// Real on-demand Minecraft Server List Ping (SLP protocol). Never fabricates status.
    pub fn ping_server(&self, address: &str, port: u16) -> ServerPingResult {
        let start = Instant::now();
        let addr_str = format!("{address}:{port}");
        let sock_addr = match addr_str.to_socket_addrs().ok().and_then(|mut it| it.next()) {
            Some(a) => a,
            None => {
                return ServerPingResult {
                    online: false,
                    latency_ms: None,
                    motd: None,
                    version_name: None,
                    players_online: None,
                    players_max: None,
                    favicon: None,
                    error: Some("Could not resolve server hostname.".into()),
                }
            }
        };

        let mut stream = match TcpStream::connect_timeout(&sock_addr, Duration::from_secs(4)) {
            Ok(s) => s,
            Err(e) => {
                return ServerPingResult {
                    online: false,
                    latency_ms: None,
                    motd: None,
                    version_name: None,
                    players_online: None,
                    players_max: None,
                    favicon: None,
                    error: Some(format!("Unreachable: {e}")),
                }
            }
        };
        let _ = stream.set_read_timeout(Some(Duration::from_secs(4)));
        let _ = stream.set_write_timeout(Some(Duration::from_secs(4)));

        // Handshake packet (ID 0x00, protocol 767, host, port, next state = 1 status)
        let mut handshake = Vec::new();
        write_varint(&mut handshake, 0x00);
        write_varint(&mut handshake, 767);
        write_varint(&mut handshake, address.len() as i32);
        handshake.extend_from_slice(address.as_bytes());
        handshake.extend_from_slice(&port.to_be_bytes());
        write_varint(&mut handshake, 1);

        let mut pkt = Vec::new();
        write_varint(&mut pkt, handshake.len() as i32);
        pkt.extend_from_slice(&handshake);
        // Status request packet (length 1, id 0x00)
        pkt.extend_from_slice(&[0x01, 0x00]);

        if stream.write_all(&pkt).is_err() {
            return offline_ping("Failed sending status handshake.");
        }

        let _pkt_len = read_varint(&mut stream).unwrap_or(0);
        let pkt_id = read_varint(&mut stream).unwrap_or(-1);
        if pkt_id != 0x00 {
            return offline_ping("Unexpected server response packet.");
        }
        let json_len = read_varint(&mut stream).unwrap_or(0).clamp(0, 1_048_576) as usize;
        let mut buf = vec![0u8; json_len];
        if stream.read_exact(&mut buf).is_err() {
            return offline_ping("Truncated server status response.");
        }
        let latency_ms = start.elapsed().as_millis() as u64;
        let Ok(val) = serde_json::from_slice::<serde_json::Value>(&buf) else {
            return offline_ping("Invalid JSON status response.");
        };

        let motd = val["description"]["text"]
            .as_str()
            .or_else(|| val["description"].as_str())
            .map(String::from);

        ServerPingResult {
            online: true,
            latency_ms: Some(latency_ms),
            motd,
            version_name: val["version"]["name"].as_str().map(String::from),
            players_online: val["players"]["online"].as_u64(),
            players_max: val["players"]["max"].as_u64(),
            favicon: val["favicon"].as_str().map(String::from),
            error: None,
        }
    }
}

fn offline_ping(err: &str) -> ServerPingResult {
    ServerPingResult {
        online: false,
        latency_ms: None,
        motd: None,
        version_name: None,
        players_online: None,
        players_max: None,
        favicon: None,
        error: Some(err.into()),
    }
}

fn write_varint(buf: &mut Vec<u8>, mut val: i32) {
    loop {
        let mut temp = (val & 0x7F) as u8;
        val = ((val as u32) >> 7) as i32;
        if val != 0 {
            temp |= 0x80;
        }
        buf.push(temp);
        if val == 0 {
            break;
        }
    }
}

fn read_varint(stream: &mut TcpStream) -> Option<i32> {
    let mut num_read = 0;
    let mut result = 0i32;
    let mut byte = [0u8; 1];
    loop {
        stream.read_exact(&mut byte).ok()?;
        let val = (byte[0] & 0x7F) as i32;
        result |= val << (7 * num_read);
        num_read += 1;
        if num_read > 5 {
            return None;
        }
        if (byte[0] & 0x80) == 0 {
            break;
        }
    }
    Some(result)
}
