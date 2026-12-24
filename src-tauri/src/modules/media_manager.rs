use crate::error::{LauncherError, Result};
use crate::modules::launcher_core::LauncherPaths;
use crate::modules::profile_manager::ProfileManager;
use base64::{engine::general_purpose::STANDARD as B64, Engine};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use std::fs::{self, File};
use std::io::Write;
use std::path::PathBuf;
use zip::write::SimpleFileOptions;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MediaItem {
    pub id: String,
    pub profile_id: String,
    pub profile_name: String,
    pub kind: String, // "screenshot" | "replay"
    pub file_name: String,
    pub file_path: String,
    pub size_bytes: u64,
    pub modified_at: String,
    pub preview_data_url: Option<String>,
}

#[derive(Clone)]
pub struct MediaManager {
    profiles: ProfileManager,
    paths: LauncherPaths,
}

impl MediaManager {
    pub fn new(profiles: ProfileManager, paths: LauncherPaths) -> Self {
        Self { profiles, paths }
    }

    pub fn list_screenshots(&self, profile_id: Option<&str>) -> Result<Vec<MediaItem>> {
        self.scan_kind("screenshot", "screenshots", profile_id)
    }

    pub fn list_replays(&self, profile_id: Option<&str>) -> Result<Vec<MediaItem>> {
        self.scan_kind("replay", "replay_recordings", profile_id)
    }

    fn scan_kind(
        &self,
        kind: &str,
        folder: &str,
        filter_profile: Option<&str>,
    ) -> Result<Vec<MediaItem>> {
        let profiles = self.profiles.list_profiles()?;
        let mut items = Vec::new();
        for prof in profiles {
            if let Some(pid) = filter_profile.filter(|s| !s.is_empty() && *s != "all") {
                if prof.id != pid {
                    continue;
                }
            }
            let dir = PathBuf::from(&prof.game_dir).join(folder);
            if !dir.exists() {
                continue;
            }
            let Ok(entries) = fs::read_dir(&dir) else {
                continue;
            };
            for entry in entries.flatten() {
                let p = entry.path();
                if !p.is_file() {
                    continue;
                }
                let ext = p
                    .extension()
                    .and_then(|s| s.to_str())
                    .unwrap_or_default()
                    .to_ascii_lowercase();
                if kind == "screenshot" && !["png", "jpg", "jpeg", "webp"].contains(&ext.as_str()) {
                    continue;
                }
                if kind == "replay" && ext != "mcpr" && ext != "zip" {
                    continue;
                }
                let meta = entry.metadata().ok();
                let size_bytes = meta.as_ref().map(|m| m.len()).unwrap_or(0);
                let modified_at = meta
                    .and_then(|m| m.modified().ok())
                    .map(|st| DateTime::<Utc>::from(st).to_rfc3339())
                    .unwrap_or_default();
                let file_name = entry.file_name().to_string_lossy().to_string();
                let preview_data_url = if kind == "screenshot" && size_bytes <= 8 * 1024 * 1024 {
                    fs::read(&p).ok().map(|b| {
                        let mime = if ext == "jpg" || ext == "jpeg" {
                            "image/jpeg"
                        } else if ext == "webp" {
                            "image/webp"
                        } else {
                            "image/png"
                        };
                        format!("data:{mime};base64,{}", B64.encode(b))
                    })
                } else {
                    None
                };

                items.push(MediaItem {
                    id: format!("{}:{file_name}", prof.id),
                    profile_id: prof.id.clone(),
                    profile_name: prof.name.clone(),
                    kind: kind.to_string(),
                    file_name,
                    file_path: p.to_string_lossy().to_string(),
                    size_bytes,
                    modified_at,
                    preview_data_url,
                });
            }
        }
        items.sort_by(|a, b| b.modified_at.cmp(&a.modified_at));
        Ok(items)
    }

    pub fn backup_media(&self, profile_id: &str) -> Result<String> {
        let profile = self.profiles.get_profile(profile_id)?;
        let game_dir = PathBuf::from(&profile.game_dir);
        let stamp = Utc::now().format("%Y%m%d_%H%M%S");
        let dest = self.paths.backups.join(format!(
            "media_{}_{stamp}.zip",
            &profile.id[..8.min(profile.id.len())]
        ));
        fs::create_dir_all(&self.paths.backups)?;
        let file = File::create(&dest)?;
        let mut zip = zip::ZipWriter::new(file);
        let opts = SimpleFileOptions::default();

        let mut added = 0usize;
        for folder in ["screenshots", "replay_recordings"] {
            let dir = game_dir.join(folder);
            if !dir.exists() {
                continue;
            }
            for entry in fs::read_dir(&dir)?.flatten() {
                let p = entry.path();
                if p.is_file() {
                    let name = format!("{folder}/{}", entry.file_name().to_string_lossy());
                    zip.start_file(&name, opts)?;
                    let bytes = fs::read(&p)?;
                    zip.write_all(&bytes)?;
                    added += 1;
                }
            }
        }
        zip.finish()?;
        if added == 0 {
            let _ = fs::remove_file(&dest);
            return Err(LauncherError::NotFound(
                "No screenshots or replay files found to back up.".into(),
            ));
        }
        Ok(dest.to_string_lossy().to_string())
    }
}
