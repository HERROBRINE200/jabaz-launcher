use crate::error::{LauncherError, Result};
use crate::modules::database::Database;
use crate::modules::launcher_core::verify_file_hash;
use chrono::Utc;
use futures_util::StreamExt;
use reqwest::{header, Client};
use rusqlite::params;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};
use tokio::sync::Semaphore;
use tokio_util::sync::CancellationToken;
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum DownloadStatus {
    Queued,
    Downloading,
    Paused,
    Verifying,
    Completed,
    Failed,
    Cancelled,
}

impl DownloadStatus {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Queued => "queued",
            Self::Downloading => "downloading",
            Self::Paused => "paused",
            Self::Verifying => "verifying",
            Self::Completed => "completed",
            Self::Failed => "failed",
            Self::Cancelled => "cancelled",
        }
    }

    pub fn from_db(s: &str) -> Self {
        match s {
            "downloading" => Self::Downloading,
            "paused" => Self::Paused,
            "verifying" => Self::Verifying,
            "completed" => Self::Completed,
            "failed" => Self::Failed,
            "cancelled" => Self::Cancelled,
            _ => Self::Queued,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DownloadTask {
    pub id: String,
    pub label: String,
    pub url: String,
    pub dest_path: String,
    pub expected_hash: Option<String>,
    pub status: DownloadStatus,
    pub bytes_downloaded: u64,
    pub total_bytes: Option<u64>,
    pub speed_bps: u64,
    pub eta_seconds: Option<u64>,
    pub attempts: u32,
    pub error_message: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone)]
pub struct DownloadRequest {
    pub label: String,
    pub url: String,
    pub dest_path: PathBuf,
    pub expected_hash: Option<String>,
}

/// Manages concurrent async downloads with retry, HTTP Range resume, hash verification,
/// cancellation tokens, SQLite persistence, and Tauri event progress streaming.
#[derive(Clone)]
pub struct DownloadEngine {
    client: Client,
    db: Database,
    max_concurrent: Arc<Mutex<usize>>,
    tokens: Arc<Mutex<HashMap<String, CancellationToken>>>,
    path_locks: Arc<Mutex<HashMap<PathBuf, Arc<tokio::sync::Mutex<()>>>>>,
}

struct ProgressUpdate<'a> {
    id: &'a str,
    status: DownloadStatus,
    downloaded: u64,
    total: Option<u64>,
    speed_bps: u64,
    attempts: u32,
    app: Option<&'a AppHandle>,
    label: &'a str,
}

pub type BatchProgressCallback = Arc<dyn Fn(usize, usize, &str) + Send + Sync>;

impl DownloadEngine {
    pub fn new(client: Client, db: Database, max_concurrent: usize) -> Self {
        Self {
            client,
            db,
            max_concurrent: Arc::new(Mutex::new(max_concurrent.clamp(1, 16))),
            tokens: Arc::new(Mutex::new(HashMap::new())),
            path_locks: Arc::new(Mutex::new(HashMap::new())),
        }
    }

    fn lock_for_path(&self, path: &Path) -> Arc<tokio::sync::Mutex<()>> {
        let mut guard = self.path_locks.lock().unwrap_or_else(|e| e.into_inner());
        guard
            .entry(path.to_path_buf())
            .or_insert_with(|| Arc::new(tokio::sync::Mutex::new(())))
            .clone()
    }

    pub fn set_max_concurrent(&self, limit: usize) {
        if let Ok(mut g) = self.max_concurrent.lock() {
            *g = limit.clamp(1, 16);
        }
    }

    pub fn list_downloads(&self) -> Result<Vec<DownloadTask>> {
        self.db.with_conn(|conn| {
            let mut stmt = conn.prepare(
                "SELECT id, label, url, dest_path, expected_hash, status,
                        bytes_downloaded, total_bytes, speed_bps, attempts,
                        error_message, created_at, updated_at
                 FROM downloads ORDER BY updated_at DESC LIMIT 200",
            )?;
            let rows = stmt
                .query_map([], |row| {
                    let bytes_downloaded: i64 = row.get(6)?;
                    let total_bytes: Option<i64> = row.get(7)?;
                    let speed_bps: i64 = row.get(8)?;
                    let eta_seconds = match total_bytes {
                        Some(tot) if tot > bytes_downloaded && speed_bps > 0 => {
                            Some(((tot - bytes_downloaded) / speed_bps) as u64)
                        }
                        _ => None,
                    };
                    Ok(DownloadTask {
                        id: row.get(0)?,
                        label: row.get(1)?,
                        url: row.get(2)?,
                        dest_path: row.get(3)?,
                        expected_hash: row.get(4)?,
                        status: DownloadStatus::from_db(&row.get::<_, String>(5)?),
                        bytes_downloaded: bytes_downloaded.max(0) as u64,
                        total_bytes: total_bytes.map(|v| v.max(0) as u64),
                        speed_bps: speed_bps.max(0) as u64,
                        eta_seconds,
                        attempts: row.get::<_, i64>(9)?.max(0) as u32,
                        error_message: row.get(10)?,
                        created_at: row.get(11)?,
                        updated_at: row.get(12)?,
                    })
                })?
                .collect::<std::result::Result<Vec<_>, _>>()?;
            Ok(rows)
        })
    }

    pub fn cancel(&self, id: &str) -> Result<()> {
        if let Ok(mut tokens) = self.tokens.lock() {
            if let Some(tok) = tokens.remove(id) {
                tok.cancel();
            }
        }
        self.update_status(id, DownloadStatus::Cancelled, None)?;
        Ok(())
    }

    pub fn pause(&self, id: &str) -> Result<()> {
        if let Ok(mut tokens) = self.tokens.lock() {
            if let Some(tok) = tokens.remove(id) {
                tok.cancel();
            }
        }
        self.update_status(id, DownloadStatus::Paused, None)?;
        Ok(())
    }

    pub fn clear_completed(&self) -> Result<usize> {
        self.db.with_conn(|conn| {
            let count = conn.execute(
                "DELETE FROM downloads WHERE status IN ('completed', 'cancelled')",
                [],
            )?;
            Ok(count)
        })
    }

    pub fn register_task(&self, req: &DownloadRequest) -> Result<DownloadTask> {
        let now = Utc::now().to_rfc3339();
        let id = Uuid::new_v4().to_string();
        let task = DownloadTask {
            id: id.clone(),
            label: req.label.clone(),
            url: req.url.clone(),
            dest_path: req.dest_path.to_string_lossy().to_string(),
            expected_hash: req.expected_hash.clone(),
            status: DownloadStatus::Queued,
            bytes_downloaded: 0,
            total_bytes: None,
            speed_bps: 0,
            eta_seconds: None,
            attempts: 0,
            error_message: None,
            created_at: now.clone(),
            updated_at: now,
        };
        self.db.with_conn(|conn| {
            conn.execute(
                "INSERT INTO downloads (id, label, url, dest_path, expected_hash, status,
                 bytes_downloaded, total_bytes, speed_bps, attempts, error_message, created_at, updated_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)",
                params![
                    task.id,
                    task.label,
                    task.url,
                    task.dest_path,
                    task.expected_hash,
                    task.status.as_str(),
                    task.bytes_downloaded as i64,
                    task.total_bytes.map(|v| v as i64),
                    task.speed_bps as i64,
                    task.attempts as i64,
                    task.error_message,
                    task.created_at,
                    task.updated_at,
                ],
            )?;
            Ok(())
        })?;
        Ok(task)
    }

    fn update_status(&self, id: &str, status: DownloadStatus, error: Option<String>) -> Result<()> {
        let now = Utc::now().to_rfc3339();
        self.db.with_conn(|conn| {
            conn.execute(
                "UPDATE downloads SET status = ?1, error_message = ?2, updated_at = ?3 WHERE id = ?4",
                params![status.as_str(), error, now, id],
            )?;
            Ok(())
        })
    }

    fn update_progress(&self, u: ProgressUpdate<'_>) {
        let now = Utc::now().to_rfc3339();
        let _ = self.db.with_conn(|conn| {
            conn.execute(
                "UPDATE downloads SET status = ?1, bytes_downloaded = ?2, total_bytes = ?3,
                 speed_bps = ?4, attempts = ?5, updated_at = ?6 WHERE id = ?7",
                params![
                    u.status.as_str(),
                    u.downloaded as i64,
                    u.total.map(|v| v as i64),
                    u.speed_bps as i64,
                    u.attempts as i64,
                    now,
                    u.id,
                ],
            )?;
            Ok(())
        });
        if let Some(app_handle) = u.app {
            let eta_seconds = match u.total {
                Some(t) if t > u.downloaded && u.speed_bps > 0 => {
                    Some((t - u.downloaded) / u.speed_bps)
                }
                _ => None,
            };
            let _ = app_handle.emit(
                "download:progress",
                serde_json::json!({
                    "id": u.id,
                    "label": u.label,
                    "status": u.status.as_str(),
                    "bytes_downloaded": u.downloaded,
                    "total_bytes": u.total,
                    "speed_bps": u.speed_bps,
                    "eta_seconds": eta_seconds,
                }),
            );
        }
    }

    /// Downloads a single file with optional resume, retries (up to 3), SHA verification,
    /// and never executes downloaded files.
    pub async fn download_file(
        &self,
        req: DownloadRequest,
        existing_task_id: Option<String>,
        app: Option<&AppHandle>,
    ) -> Result<PathBuf> {
        // Validate URL scheme strictly (HTTPS only to prevent MITM tampering).
        crate::modules::launcher_core::ensure_https_url(&req.url)?;

        let path_lock = self.lock_for_path(&req.dest_path);
        let _path_guard = path_lock.lock().await;

        // Fast path: skip if destination exists and hash matches.
        if req.dest_path.exists() {
            if let Some(ref hash) = req.expected_hash {
                if verify_file_hash(&req.dest_path, hash).is_ok() {
                    if let Some(ref id) = existing_task_id {
                        let _ = self.update_status(id, DownloadStatus::Completed, None);
                    }
                    return Ok(req.dest_path);
                }
            }
        }

        let task_id = match existing_task_id {
            Some(id) => id,
            None => self.register_task(&req)?.id,
        };

        let token = CancellationToken::new();
        if let Ok(mut tokens) = self.tokens.lock() {
            tokens.insert(task_id.clone(), token.clone());
        }

        let result = self.download_with_retry(&task_id, &req, &token, app).await;

        if let Ok(mut tokens) = self.tokens.lock() {
            tokens.remove(&task_id);
        }

        match &result {
            Ok(_) => {
                self.update_status(&task_id, DownloadStatus::Completed, None)?;
                if let Some(a) = app {
                    let _ = a.emit(
                        "download:progress",
                        serde_json::json!({
                            "id": task_id,
                            "label": req.label,
                            "status": "completed",
                        }),
                    );
                }
            }
            Err(LauncherError::Cancelled) => {
                // Leave status as paused or cancelled depending on caller.
            }
            Err(err) => {
                let _ = self.update_status(&task_id, DownloadStatus::Failed, Some(err.to_string()));
                if let Some(a) = app {
                    let _ = a.emit(
                        "download:progress",
                        serde_json::json!({
                            "id": task_id,
                            "label": req.label,
                            "status": "failed",
                            "error": err.to_string(),
                        }),
                    );
                }
            }
        }

        result
    }

    async fn download_with_retry(
        &self,
        task_id: &str,
        req: &DownloadRequest,
        token: &CancellationToken,
        app: Option<&AppHandle>,
    ) -> Result<PathBuf> {
        let part_path = req.dest_path.with_extension(format!(
            "{}.part",
            req.dest_path
                .extension()
                .and_then(|s| s.to_str())
                .unwrap_or("bin")
        ));
        if let Some(parent) = req.dest_path.parent() {
            fs::create_dir_all(parent)?;
        }

        // If a previous download finished writing `.part` and passed SHA verification, promote it directly.
        if part_path.exists() {
            if let Some(ref expected) = req.expected_hash {
                if verify_file_hash(&part_path, expected).is_ok() {
                    Self::promote_part_file(&part_path, &req.dest_path)?;
                    return Ok(req.dest_path.clone());
                }
            }
        }

        let max_attempts: u32 = 3;
        let mut last_err: Option<LauncherError> = None;

        for attempt in 1..=max_attempts {
            if token.is_cancelled() {
                return Err(LauncherError::Cancelled);
            }
            match self
                .download_attempt(task_id, req, &part_path, attempt, token, app)
                .await
            {
                Ok(final_path) => return Ok(final_path),
                Err(LauncherError::Cancelled) => return Err(LauncherError::Cancelled),
                Err(err) => {
                    // Delete corrupt, mismatched, or out-of-range (HTTP 416) `.part` file before retrying cleanly from byte 0.
                    if matches!(
                        err,
                        LauncherError::HashMismatch { .. }
                            | LauncherError::Api { status: 416, .. }
                            | LauncherError::Network(_)
                    ) {
                        let _ = fs::remove_file(&part_path);
                    }
                    last_err = Some(err);
                    if attempt < max_attempts {
                        tokio::select! {
                            _ = tokio::time::sleep(Duration::from_millis(500 * (attempt as u64) * 2)) => {},
                            _ = token.cancelled() => return Err(LauncherError::Cancelled),
                        }
                    }
                }
            }
        }
        Err(last_err.unwrap_or_else(|| LauncherError::Internal("Download failed".into())))
    }

    async fn download_attempt(
        &self,
        task_id: &str,
        req: &DownloadRequest,
        part_path: &Path,
        attempt: u32,
        token: &CancellationToken,
        app: Option<&AppHandle>,
    ) -> Result<PathBuf> {
        let mut existing_len = if attempt == 1 && part_path.exists() {
            fs::metadata(part_path)?.len()
        } else {
            if part_path.exists() {
                let _ = fs::remove_file(part_path);
            }
            0
        };

        let mut request = self.client.get(&req.url);
        if existing_len > 0 {
            request = request.header(header::RANGE, format!("bytes={existing_len}-"));
        }

        let mut response = request.send().await?;
        let mut status = response.status();

        // Handle HTTP 416 (Range Not Satisfiable) or invalid Range on stale `.part` files by discarding `.part`
        // and immediately re-downloading cleanly from byte 0 without a Range header.
        if existing_len > 0 && (status.as_u16() == 416 || status.as_u16() == 400) {
            drop(response);
            let _ = fs::remove_file(part_path);
            existing_len = 0;
            response = self.client.get(&req.url).send().await?;
            status = response.status();
        }

        if !status.is_success() && status.as_u16() != 206 {
            return Err(LauncherError::Api {
                status: status.as_u16(),
                message: format!("Failed to download {}", req.label),
            });
        }

        let resuming = status.as_u16() == 206 && existing_len > 0;
        let start_offset = if resuming { existing_len } else { 0 };
        let total_bytes = if resuming {
            response
                .headers()
                .get(header::CONTENT_RANGE)
                .and_then(|v| v.to_str().ok())
                .and_then(|s| s.rsplit('/').next())
                .and_then(|n| n.parse::<u64>().ok())
                .or_else(|| response.content_length().map(|c| c + existing_len))
        } else {
            response.content_length()
        };

        let mut file = if resuming {
            OpenOptions::new()
                .create(true)
                .append(true)
                .open(part_path)?
        } else {
            OpenOptions::new()
                .create(true)
                .write(true)
                .truncate(true)
                .open(part_path)?
        };

        let mut downloaded = start_offset;
        let mut last_tick = Instant::now();
        let mut bytes_since_tick: u64 = 0;
        let mut stream = response.bytes_stream();

        self.update_progress(ProgressUpdate {
            id: task_id,
            status: DownloadStatus::Downloading,
            downloaded,
            total: total_bytes,
            speed_bps: 0,
            attempts: attempt,
            app,
            label: &req.label,
        });

        loop {
            tokio::select! {
                _ = token.cancelled() => {
                    let _ = file.flush();
                    return Err(LauncherError::Cancelled);
                }
                chunk_opt = stream.next() => {
                    match chunk_opt {
                        Some(Ok(chunk)) => {
                            file.write_all(&chunk)?;
                            downloaded += chunk.len() as u64;
                            bytes_since_tick += chunk.len() as u64;
                            let elapsed = last_tick.elapsed();
                            if elapsed >= Duration::from_millis(250) {
                                let speed = (bytes_since_tick as f64 / elapsed.as_secs_f64()) as u64;
                                self.update_progress(ProgressUpdate {
                                    id: task_id,
                                    status: DownloadStatus::Downloading,
                                    downloaded,
                                    total: total_bytes,
                                    speed_bps: speed,
                                    attempts: attempt,
                                    app,
                                    label: &req.label,
                                });
                                last_tick = Instant::now();
                                bytes_since_tick = 0;
                            }
                        }
                        Some(Err(e)) => return Err(LauncherError::from(e)),
                        None => break,
                    }
                }
            }
        }
        file.flush()?;
        drop(file);

        // Verify downloaded byte length matches server Content-Length / Content-Range when known.
        if let Some(expected_len) = total_bytes {
            if downloaded != expected_len {
                let _ = fs::remove_file(part_path);
                return Err(LauncherError::Network(format!(
                    "Incomplete download for {}: expected {expected_len} bytes, received {downloaded} bytes",
                    req.label
                )));
            }
        }

        // Verify integrity when hash is provided.
        if let Some(ref expected) = req.expected_hash {
            self.update_progress(ProgressUpdate {
                id: task_id,
                status: DownloadStatus::Verifying,
                downloaded,
                total: total_bytes,
                speed_bps: 0,
                attempts: attempt,
                app,
                label: &req.label,
            });
            verify_file_hash(part_path, expected)?;
        }

        Self::promote_part_file(part_path, &req.dest_path)?;

        self.update_progress(ProgressUpdate {
            id: task_id,
            status: DownloadStatus::Completed,
            downloaded,
            total: Some(downloaded),
            speed_bps: 0,
            attempts: attempt,
            app,
            label: &req.label,
        });

        Ok(req.dest_path.clone())
    }

    fn promote_part_file(part_path: &Path, dest_path: &Path) -> Result<()> {
        if dest_path.exists() {
            let _ = fs::remove_file(dest_path);
        }
        if fs::rename(part_path, dest_path).is_err() {
            fs::copy(part_path, dest_path)?;
            let _ = fs::remove_file(part_path);
        }
        Ok(())
    }

    /// Downloads a batch of files concurrently honoring `max_concurrent`.
    pub async fn download_batch(
        &self,
        items: Vec<DownloadRequest>,
        app: Option<AppHandle>,
        on_item_done: Option<BatchProgressCallback>,
    ) -> Result<Vec<PathBuf>> {
        let concurrency = *self
            .max_concurrent
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        let sem = Arc::new(Semaphore::new(concurrency));
        let total = items.len();
        let completed = Arc::new(std::sync::atomic::AtomicUsize::new(0));
        let mut handles = Vec::with_capacity(total);

        for req in items {
            let engine = self.clone();
            let sem_clone = sem.clone();
            let app_clone = app.clone();
            let completed_clone = completed.clone();
            let cb = on_item_done.clone();

            handles.push(tokio::spawn(async move {
                let _permit = sem_clone
                    .acquire_owned()
                    .await
                    .map_err(|_| LauncherError::Internal("Semaphore closed".into()))?;
                let label = req.label.clone();
                let res = engine.download_file(req, None, app_clone.as_ref()).await;
                let done = completed_clone.fetch_add(1, std::sync::atomic::Ordering::SeqCst) + 1;
                if let Some(callback) = cb {
                    callback(done, total, &label);
                }
                res
            }));
        }

        let mut results = Vec::with_capacity(total);
        for handle in handles {
            let path = handle
                .await
                .map_err(|e| LauncherError::Internal(format!("Download task panicked: {e}")))??;
            results.push(path);
        }
        Ok(results)
    }

    pub async fn retry_task(&self, task_id: &str, app: Option<&AppHandle>) -> Result<PathBuf> {
        let task = self
            .list_downloads()?
            .into_iter()
            .find(|t| t.id == task_id)
            .ok_or_else(|| LauncherError::NotFound("Download task not found".into()))?;

        let req = DownloadRequest {
            label: task.label,
            url: task.url,
            dest_path: PathBuf::from(task.dest_path),
            expected_hash: task.expected_hash,
        };
        self.download_file(req, Some(task_id.to_string()), app)
            .await
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use sha1::{Digest, Sha1};
    use tempfile::tempdir;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    #[tokio::test]
    async fn rejects_insecure_http_downloads_and_persists_cancel() {
        let dir = tempdir().unwrap();
        let db = Database::in_memory().unwrap();
        let engine = DownloadEngine::new(Client::new(), db, 4);
        let req = DownloadRequest {
            label: "Insecure Test".into(),
            url: "http://example.com/file.jar".into(),
            dest_path: dir.path().join("file.jar"),
            expected_hash: None,
        };
        assert!(matches!(
            engine.download_file(req.clone(), None, None).await,
            Err(LauncherError::Security(_))
        ));

        let task = engine.register_task(&req).unwrap();
        assert_eq!(task.status, DownloadStatus::Queued);
        engine.cancel(&task.id).unwrap();
        let updated = engine.list_downloads().unwrap();
        assert_eq!(updated[0].status, DownloadStatus::Cancelled);
        assert_eq!(engine.clear_completed().unwrap(), 1);
    }

    #[tokio::test]
    async fn recovers_from_http_416_stale_part_file() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let payload = b"minecraft-asset-binary-payload";
        let expected_sha1 = format!("{:x}", Sha1::digest(payload));

        tokio::spawn(async move {
            for _ in 0..2 {
                let Ok((mut sock, _)) = listener.accept().await else {
                    break;
                };
                let mut buf = [0u8; 2048];
                let n = sock.read(&mut buf).await.unwrap_or(0);
                let req_str = String::from_utf8_lossy(&buf[..n]).to_ascii_lowercase();
                if req_str.contains("range:") {
                    let resp = "HTTP/1.1 416 Range Not Satisfiable\r\nContent-Length: 0\r\nConnection: close\r\n\r\n";
                    let _ = sock.write_all(resp.as_bytes()).await;
                } else {
                    let hdr = format!(
                        "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                        payload.len()
                    );
                    let _ = sock.write_all(hdr.as_bytes()).await;
                    let _ = sock.write_all(payload).await;
                }
            }
        });

        let dir = tempdir().unwrap();
        let db = Database::in_memory().unwrap();
        let engine = DownloadEngine::new(Client::new(), db, 2);
        let dest = dir.path().join("a27a9485");
        let stale_part = dest.with_extension("bin.part");
        // Simulate stale full-size/oversized `.part` file left on disk triggering 416 when Range is sent.
        fs::write(
            &stale_part,
            b"stale-corrupted-part-bytes-longer-than-expected",
        )
        .unwrap();

        let req = DownloadRequest {
            label: "Asset a27a9485".into(),
            url: format!("http://{addr}/a2/a27a9485"),
            dest_path: dest.clone(),
            expected_hash: Some(expected_sha1),
        };
        let task = engine.register_task(&req).unwrap();
        let cancel = CancellationToken::new();
        let out = engine
            .download_with_retry(&task.id, &req, &cancel, None)
            .await
            .unwrap();
        assert_eq!(out, dest);
        assert_eq!(fs::read(&dest).unwrap(), payload);
        assert!(!stale_part.exists());
    }
}
