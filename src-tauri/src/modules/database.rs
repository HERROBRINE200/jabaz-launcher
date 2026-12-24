use crate::error::{LauncherError, Result};
use chrono::Utc;
use rusqlite::{params, Connection};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

const LATEST_SCHEMA_VERSION: i32 = 1;

/// Thread-safe SQLite database handle with schema migrations and backup/restore.
#[derive(Clone)]
pub struct Database {
    conn: Arc<Mutex<Connection>>,
    path: PathBuf,
}

impl Database {
    pub fn open(path: &Path) -> Result<Self> {
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent)?;
        }
        let conn = Connection::open(path)?;
        conn.execute_batch(
            "PRAGMA journal_mode = WAL;
             PRAGMA foreign_keys = ON;
             PRAGMA synchronous = NORMAL;
             PRAGMA busy_timeout = 5000;",
        )?;
        let db = Self {
            conn: Arc::new(Mutex::new(conn)),
            path: path.to_path_buf(),
        };
        db.migrate()?;
        Ok(db)
    }

    pub fn in_memory() -> Result<Self> {
        let conn = Connection::open_in_memory()?;
        conn.execute_batch("PRAGMA foreign_keys = ON;")?;
        let db = Self {
            conn: Arc::new(Mutex::new(conn)),
            path: PathBuf::from(":memory:"),
        };
        db.migrate()?;
        Ok(db)
    }

    pub fn with_conn<F, T>(&self, f: F) -> Result<T>
    where
        F: FnOnce(&Connection) -> Result<T>,
    {
        let guard = self
            .conn
            .lock()
            .map_err(|_| LauncherError::Database("Database mutex poisoned".into()))?;
        f(&guard)
    }

    pub fn with_conn_mut<F, T>(&self, f: F) -> Result<T>
    where
        F: FnOnce(&mut Connection) -> Result<T>,
    {
        let mut guard = self
            .conn
            .lock()
            .map_err(|_| LauncherError::Database("Database mutex poisoned".into()))?;
        f(&mut guard)
    }

    pub fn backup_to(&self, backup_dir: &Path) -> Result<PathBuf> {
        fs::create_dir_all(backup_dir)?;
        let stamp = Utc::now().format("%Y%m%d_%H%M%S");
        let dest = backup_dir.join(format!("jabaz_db_backup_{stamp}.sqlite"));
        if self.path == Path::new(":memory:") {
            return Err(LauncherError::Validation(
                "Cannot backup in-memory database".into(),
            ));
        }
        self.with_conn(|conn| {
            conn.execute(
                "VACUUM INTO ?1",
                params![dest.to_string_lossy().to_string()],
            )?;
            Ok(())
        })?;
        Ok(dest)
    }

    pub fn db_path(&self) -> &Path {
        &self.path
    }

    fn migrate(&self) -> Result<()> {
        self.with_conn_mut(|conn| {
            conn.execute_batch(
                "CREATE TABLE IF NOT EXISTS schema_migrations (
                    version INTEGER PRIMARY KEY,
                    applied_at TEXT NOT NULL
                );",
            )?;
            let current: i32 = conn
                .query_row(
                    "SELECT COALESCE(MAX(version), 0) FROM schema_migrations",
                    [],
                    |row| row.get(0),
                )
                .unwrap_or(0);

            if current < 1 {
                let tx = conn.transaction()?;
                tx.execute_batch(MIGRATION_V1)?;
                tx.execute(
                    "INSERT INTO schema_migrations (version, applied_at) VALUES (?1, ?2)",
                    params![LATEST_SCHEMA_VERSION, Utc::now().to_rfc3339()],
                )?;
                tx.commit()?;
            }
            Ok(())
        })
    }
}

const MIGRATION_V1: &str = r#"
CREATE TABLE IF NOT EXISTS accounts (
    id TEXT PRIMARY KEY,
    uuid TEXT NOT NULL UNIQUE,
    username TEXT NOT NULL,
    skin_url TEXT,
    cape_url TEXT,
    is_active INTEGER NOT NULL DEFAULT 0,
    entitlement_verified INTEGER NOT NULL DEFAULT 0,
    expires_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS versions (
    id TEXT PRIMARY KEY,
    version_type TEXT NOT NULL,
    url TEXT NOT NULL,
    sha1 TEXT,
    release_time TEXT NOT NULL,
    installed INTEGER NOT NULL DEFAULT 0,
    java_major INTEGER,
    cached_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS installations (
    id TEXT PRIMARY KEY,
    version_id TEXT NOT NULL,
    loader TEXT NOT NULL DEFAULT 'vanilla',
    loader_version TEXT,
    install_dir TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'not_installed',
    client_sha1 TEXT,
    total_files INTEGER NOT NULL DEFAULT 0,
    verified_files INTEGER NOT NULL DEFAULT 0,
    installed_at TEXT,
    last_verified_at TEXT
);

CREATE TABLE IF NOT EXISTS profiles (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    icon TEXT NOT NULL DEFAULT 'cube',
    minecraft_version TEXT NOT NULL,
    loader TEXT NOT NULL DEFAULT 'vanilla',
    loader_version TEXT,
    java_path TEXT,
    ram_min_mb INTEGER NOT NULL DEFAULT 2048,
    ram_max_mb INTEGER NOT NULL DEFAULT 4096,
    resolution_width INTEGER NOT NULL DEFAULT 1280,
    resolution_height INTEGER NOT NULL DEFAULT 720,
    fullscreen INTEGER NOT NULL DEFAULT 0,
    jvm_args TEXT NOT NULL DEFAULT '',
    game_dir TEXT NOT NULL,
    is_default INTEGER NOT NULL DEFAULT 0,
    performance_preset TEXT NOT NULL DEFAULT 'balanced',
    notes TEXT NOT NULL DEFAULT '',
    last_played_at TEXT,
    play_time_seconds INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS mods (
    id TEXT PRIMARY KEY,
    profile_id TEXT NOT NULL,
    project_id TEXT,
    version_id TEXT,
    provider TEXT NOT NULL DEFAULT 'local',
    name TEXT NOT NULL,
    slug TEXT,
    version_number TEXT NOT NULL DEFAULT '',
    file_name TEXT NOT NULL,
    file_sha1 TEXT,
    enabled INTEGER NOT NULL DEFAULT 1,
    description TEXT NOT NULL DEFAULT '',
    icon_url TEXT,
    dependencies_json TEXT NOT NULL DEFAULT '[]',
    installed_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (profile_id) REFERENCES profiles(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS modpacks (
    id TEXT PRIMARY KEY,
    profile_id TEXT NOT NULL,
    name TEXT NOT NULL,
    author TEXT NOT NULL DEFAULT '',
    version TEXT NOT NULL DEFAULT '1.0.0',
    description TEXT NOT NULL DEFAULT '',
    source_format TEXT NOT NULL DEFAULT 'custom',
    source_project_id TEXT,
    minecraft_version TEXT NOT NULL,
    loader TEXT NOT NULL,
    loader_version TEXT,
    manifest_json TEXT NOT NULL DEFAULT '{}',
    missing_deps_json TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (profile_id) REFERENCES profiles(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS resource_packs (
    id TEXT PRIMARY KEY,
    profile_id TEXT NOT NULL,
    name TEXT NOT NULL,
    file_name TEXT NOT NULL,
    pack_format INTEGER,
    description TEXT NOT NULL DEFAULT '',
    enabled INTEGER NOT NULL DEFAULT 1,
    compatible INTEGER NOT NULL DEFAULT 1,
    installed_at TEXT NOT NULL,
    FOREIGN KEY (profile_id) REFERENCES profiles(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS shaders (
    id TEXT PRIMARY KEY,
    profile_id TEXT NOT NULL,
    project_id TEXT,
    version_id TEXT,
    provider TEXT NOT NULL DEFAULT 'local',
    name TEXT NOT NULL,
    file_name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    enabled INTEGER NOT NULL DEFAULT 0,
    installed_at TEXT NOT NULL,
    FOREIGN KEY (profile_id) REFERENCES profiles(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS downloads (
    id TEXT PRIMARY KEY,
    label TEXT NOT NULL,
    url TEXT NOT NULL,
    dest_path TEXT NOT NULL,
    expected_hash TEXT,
    status TEXT NOT NULL DEFAULT 'queued',
    bytes_downloaded INTEGER NOT NULL DEFAULT 0,
    total_bytes INTEGER,
    speed_bps INTEGER NOT NULL DEFAULT 0,
    attempts INTEGER NOT NULL DEFAULT 0,
    error_message TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS server_entries (
    id TEXT PRIMARY KEY,
    profile_id TEXT,
    name TEXT NOT NULL,
    address TEXT NOT NULL,
    port INTEGER NOT NULL DEFAULT 25565,
    favorite INTEGER NOT NULL DEFAULT 0,
    icon_base64 TEXT,
    last_joined_at TEXT,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS cosmetics (
    id TEXT PRIMARY KEY,
    account_uuid TEXT,
    name TEXT NOT NULL,
    category TEXT NOT NULL,
    asset_path TEXT,
    preview_key TEXT,
    equipped INTEGER NOT NULL DEFAULT 0,
    requires_mod_sync INTEGER NOT NULL DEFAULT 1,
    metadata_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS crash_reports (
    id TEXT PRIMARY KEY,
    profile_id TEXT,
    file_name TEXT NOT NULL,
    file_path TEXT NOT NULL,
    summary TEXT NOT NULL,
    likely_cause TEXT NOT NULL DEFAULT 'Unknown',
    confidence TEXT NOT NULL DEFAULT 'unknown',
    suggestions_json TEXT NOT NULL DEFAULT '[]',
    java_version TEXT,
    minecraft_version TEXT,
    detected_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS pvp_configs (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    is_active INTEGER NOT NULL DEFAULT 0,
    config_json TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_mods_profile ON mods(profile_id);
CREATE INDEX IF NOT EXISTS idx_resource_packs_profile ON resource_packs(profile_id);
CREATE INDEX IF NOT EXISTS idx_shaders_profile ON shaders(profile_id);
CREATE INDEX IF NOT EXISTS idx_downloads_status ON downloads(status);
CREATE INDEX IF NOT EXISTS idx_crash_reports_profile ON crash_reports(profile_id);
"#;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn migrations_create_all_required_tables() {
        let db = Database::in_memory().unwrap();
        let tables: Vec<String> = db
            .with_conn(|conn| {
                let mut stmt = conn
                    .prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")?;
                let rows = stmt
                    .query_map([], |r| r.get::<_, String>(0))?
                    .collect::<std::result::Result<Vec<_>, _>>()?;
                Ok(rows)
            })
            .unwrap();

        for required in [
            "accounts",
            "installations",
            "versions",
            "profiles",
            "mods",
            "modpacks",
            "resource_packs",
            "shaders",
            "downloads",
            "settings",
            "server_entries",
            "cosmetics",
            "crash_reports",
            "pvp_configs",
        ] {
            assert!(
                tables.contains(&required.to_string()),
                "Missing table: {required}"
            );
        }
    }
}
