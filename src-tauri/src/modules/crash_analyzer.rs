use crate::error::{LauncherError, Result};
use crate::modules::database::Database;
use crate::modules::profile_manager::ProfileManager;
use chrono::Utc;
use regex::Regex;
use rusqlite::params;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CrashReportItem {
    pub id: String,
    pub profile_id: Option<String>,
    pub file_name: String,
    pub file_path: String,
    pub summary: String,
    pub likely_cause: String,
    pub confidence: String, // "likely" | "possible" | "unknown"
    pub suggestions: Vec<String>,
    pub java_version: Option<String>,
    pub minecraft_version: Option<String>,
    pub excerpt: String,
    pub detected_at: String,
}

#[derive(Clone)]
pub struct CrashAnalyzer {
    db: Database,
    profiles: ProfileManager,
}

impl CrashAnalyzer {
    pub fn new(db: Database, profiles: ProfileManager) -> Self {
        Self { db, profiles }
    }

    pub fn scan_all_profiles(&self) -> Result<Vec<CrashReportItem>> {
        let profiles = self.profiles.list_profiles()?;
        let mut results = Vec::new();
        for p in profiles {
            let crash_dir = PathBuf::from(&p.game_dir).join("crash-reports");
            if crash_dir.exists() {
                if let Ok(entries) = fs::read_dir(&crash_dir) {
                    for entry in entries.flatten() {
                        let path = entry.path();
                        if path.extension().and_then(|s| s.to_str()) == Some("txt") {
                            if let Ok(item) = self.analyze_file(&path, Some(&p.id)) {
                                self.persist_report(&item);
                                results.push(item);
                            }
                        }
                    }
                }
            }
        }
        results.sort_by(|a, b| b.detected_at.cmp(&a.detected_at));
        Ok(results)
    }

    pub fn list_reports(&self) -> Result<Vec<CrashReportItem>> {
        self.db.with_conn(|conn| {
            let mut stmt = conn.prepare(
                "SELECT id, profile_id, file_name, file_path, summary, likely_cause,
                        confidence, suggestions_json, java_version, minecraft_version, detected_at
                 FROM crash_reports ORDER BY detected_at DESC LIMIT 100",
            )?;
            let rows = stmt
                .query_map([], |r| {
                    let file_path: String = r.get(3)?;
                    let excerpt = fs::read_to_string(&file_path)
                        .map(|s| s.lines().take(45).collect::<Vec<_>>().join("\n"))
                        .unwrap_or_default();
                    let sugg_raw: String = r.get(7)?;
                    Ok(CrashReportItem {
                        id: r.get(0)?,
                        profile_id: r.get(1)?,
                        file_name: r.get(2)?,
                        file_path,
                        summary: r.get(4)?,
                        likely_cause: r.get(5)?,
                        confidence: r.get(6)?,
                        suggestions: serde_json::from_str(&sugg_raw).unwrap_or_default(),
                        java_version: r.get(8)?,
                        minecraft_version: r.get(9)?,
                        excerpt,
                        detected_at: r.get(10)?,
                    })
                })?
                .collect::<std::result::Result<Vec<_>, _>>()?;
            Ok(rows)
        })
    }

    pub fn analyze_file(&self, path: &Path, profile_id: Option<&str>) -> Result<CrashReportItem> {
        let content = fs::read_to_string(path)?;
        Ok(analyze_crash_text(
            &path.file_name().unwrap_or_default().to_string_lossy(),
            &path.to_string_lossy(),
            &content,
            profile_id.map(String::from),
        ))
    }

    /// Exports a sanitized diagnostic report locally (never auto-uploads!).
    pub fn export_report(&self, report_id: &str, dest_path: &Path) -> Result<PathBuf> {
        let report = self
            .list_reports()?
            .into_iter()
            .find(|r| r.id == report_id)
            .ok_or_else(|| LauncherError::NotFound("Crash report not found".into()))?;
        let text = format!(
            "JABAZ Launcher Diagnostic Report\nGenerated: {}\nFile: {}\nMinecraft: {}\nJava: {}\n\nSummary: {}\nLikely Cause ({}): {}\n\nSuggestions:\n{}\n\n--- Relevant Log Excerpt ---\n{}\n",
            Utc::now().to_rfc3339(),
            report.file_name,
            report.minecraft_version.unwrap_or_else(|| "Unknown".into()),
            report.java_version.unwrap_or_else(|| "Unknown".into()),
            report.summary,
            report.confidence,
            report.likely_cause,
            report
                .suggestions
                .iter()
                .map(|s| format!("- {s}"))
                .collect::<Vec<_>>()
                .join("\n"),
            report.excerpt
        );
        if let Some(parent) = dest_path.parent() {
            fs::create_dir_all(parent)?;
        }
        fs::write(dest_path, text)?;
        Ok(dest_path.to_path_buf())
    }

    fn persist_report(&self, item: &CrashReportItem) {
        let sugg_json = serde_json::to_string(&item.suggestions).unwrap_or_else(|_| "[]".into());
        let _ = self.db.with_conn(|conn| {
            conn.execute(
                "INSERT INTO crash_reports (id, profile_id, file_name, file_path, summary,
                 likely_cause, confidence, suggestions_json, java_version, minecraft_version, detected_at)
                 VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11)
                 ON CONFLICT(id) DO NOTHING",
                params![
                    item.id,
                    item.profile_id,
                    item.file_name,
                    item.file_path,
                    item.summary,
                    item.likely_cause,
                    item.confidence,
                    sugg_json,
                    item.java_version,
                    item.minecraft_version,
                    item.detected_at,
                ],
            )?;
            Ok(())
        });
    }
}

pub fn analyze_crash_text(
    file_name: &str,
    file_path: &str,
    content: &str,
    profile_id: Option<String>,
) -> CrashReportItem {
    let lower = content.to_ascii_lowercase();
    let mc_re = Regex::new(r"Minecraft Version:\s*([^\r\n]+)").unwrap();
    let java_re = Regex::new(r"Java Version:\s*([^\r\n]+)").unwrap();
    let desc_re = Regex::new(r"Description:\s*([^\r\n]+)").unwrap();

    let minecraft_version = mc_re
        .captures(content)
        .and_then(|c| c.get(1))
        .map(|m| m.as_str().trim().to_string());
    let java_version = java_re
        .captures(content)
        .and_then(|c| c.get(1))
        .map(|m| m.as_str().trim().to_string());
    let summary = desc_re
        .captures(content)
        .and_then(|c| c.get(1))
        .map(|m| m.as_str().trim().to_string())
        .unwrap_or_else(|| "Unexpected game termination".into());

    let (likely_cause, confidence, suggestions) = if lower.contains("unsupportedclassversionerror")
    {
        (
            "Java version mismatch (compiled for a newer Java major version)".to_string(),
            "likely".to_string(),
            vec![
                "Check Java Manager and select a newer 64-bit Java runtime matching the Minecraft version (Java 21 for 1.20.5+, Java 17 for 1.18–1.20.4).".into(),
                "Update profile Java executable override if an older runtime is pinned.".into(),
            ],
        )
    } else if lower.contains("outofmemoryerror") {
        (
            "Insufficient JVM heap memory (OutOfMemoryError)".to_string(),
            "likely".to_string(),
            vec![
                "Increase Maximum RAM (-Xmx) in the profile settings or Performance Lab.".into(),
                "Check for memory-leaking mods or excessively high render distances.".into(),
            ],
        )
    } else if lower.contains("modresolutionexception")
        || lower.contains("missing or unsupported mandatory dependencies")
        || lower.contains("requires version")
    {
        (
            "Missing or incompatible mod dependency".to_string(),
            "likely".to_string(),
            vec![
                "Run Conflict Check in Mod Manager for this profile.".into(),
                "Install the missing dependency (for example Fabric API or Architectury) matching the exact MC version.".into(),
            ],
        )
    } else if lower.contains("duplicate mods found") {
        (
            "Duplicate mod JAR detected in profile mods folder".to_string(),
            "likely".to_string(),
            vec!["Open Mod Manager and remove or disable duplicate copies of the same mod.".into()],
        )
    } else if lower.contains("mixinapplyerror") || lower.contains("critical injection failure") {
        (
            "Mod Mixin incompatibility or loader mismatch".to_string(),
            "possible".to_string(),
            vec![
                "Verify every installed mod supports your exact Minecraft version and mod loader."
                    .into(),
                "Disable recently added mods in batches to isolate the conflict.".into(),
            ],
        )
    } else if lower.contains("glfw error")
        || lower.contains("pixel format not accelerated")
        || lower.contains("opengl")
    {
        (
            "Graphics driver or OpenGL context error".to_string(),
            "possible".to_string(),
            vec![
                "Update GPU drivers from NVIDIA, AMD, or Intel.".into(),
                "Temporarily disable shader packs to test rendering stability.".into(),
            ],
        )
    } else {
        (
            "Cause could not be determined automatically from known signatures.".to_string(),
            "unknown".to_string(),
            vec![
                "Review the full crash log excerpt below for the first 'Caused by:' exception."
                    .into(),
                "Try repairing the Minecraft installation in Versions / Installations.".into(),
            ],
        )
    };

    let excerpt = content.lines().take(50).collect::<Vec<_>>().join("\n");
    let id = format!(
        "{:x}",
        sha2::Sha256::digest(format!("{file_path}:{file_name}").as_bytes())
    )[..16]
        .to_string();

    CrashReportItem {
        id,
        profile_id,
        file_name: file_name.to_string(),
        file_path: file_path.to_string(),
        summary,
        likely_cause,
        confidence,
        suggestions,
        java_version,
        minecraft_version,
        excerpt,
        detected_at: Utc::now().to_rfc3339(),
    }
}

use sha2::Digest;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn diagnoses_common_crash_signatures_honestly() {
        let oom = "Description: Ticking entity\njava.lang.OutOfMemoryError: Java heap space\nMinecraft Version: 1.21.1\nJava Version: 21.0.4";
        let r = analyze_crash_text("crash-1.txt", "/tmp/crash-1.txt", oom, None);
        assert_eq!(r.confidence, "likely");
        assert!(r.likely_cause.contains("OutOfMemoryError"));
        assert_eq!(r.minecraft_version.as_deref(), Some("1.21.1"));

        let unk = "Description: Mystery crash\nSomething odd happened";
        let r2 = analyze_crash_text("crash-2.txt", "/tmp/crash-2.txt", unk, None);
        assert_eq!(r2.confidence, "unknown");
    }
}
