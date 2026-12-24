use crate::error::{LauncherError, Result};
use crate::modules::download_engine::{DownloadEngine, DownloadRequest};
use crate::modules::launcher_core::mojang_os_name;
use regex::Regex;
use reqwest::Client;
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct JavaRuntime {
    pub path: String,
    pub version: String,
    pub major: u32,
    pub vendor: String,
    pub arch: String,
    pub is_managed: bool,
    pub is_64bit: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct JavaCompatibility {
    pub required_major: u32,
    pub compatible_runtimes: Vec<JavaRuntime>,
    pub recommended_path: Option<String>,
    pub message: String,
}

#[derive(Debug, Deserialize)]
struct AdoptiumAsset {
    binary: AdoptiumBinary,
    version: AdoptiumVersion,
}

#[derive(Debug, Deserialize)]
struct AdoptiumBinary {
    architecture: String,
    package: AdoptiumPackage,
}

#[derive(Debug, Deserialize)]
struct AdoptiumPackage {
    name: String,
    link: String,
    checksum: String,
    size: u64,
}

#[derive(Debug, Deserialize)]
struct AdoptiumVersion {
    openjdk_version: String,
    major: u32,
}

/// Discovers local Java runtimes, validates compatibility against Minecraft release metadata,
/// and optionally downloads official Eclipse Adoptium Temurin runtimes.
#[derive(Clone)]
pub struct JavaManager {
    client: Client,
    runtimes_dir: PathBuf,
}

impl JavaManager {
    pub fn new(client: Client, runtimes_dir: PathBuf) -> Self {
        Self {
            client,
            runtimes_dir,
        }
    }

    pub fn detect_runtimes(&self) -> Vec<JavaRuntime> {
        let mut candidates = HashSet::new();

        // 1. JAVA_HOME
        if let Ok(java_home) = std::env::var("JAVA_HOME") {
            if let Some(exe) = java_binary_in_home(Path::new(&java_home)) {
                candidates.insert(exe);
            }
        }

        // 2. PATH entries
        if let Ok(path_env) = std::env::var("PATH") {
            let exe_name = if cfg!(target_os = "windows") {
                "java.exe"
            } else {
                "java"
            };
            for dir in std::env::split_paths(&path_env) {
                let p = dir.join(exe_name);
                if p.is_file() {
                    candidates.insert(p);
                }
            }
        }

        // 3. Managed JABAZ runtimes directory
        if self.runtimes_dir.exists() {
            self.collect_javas_in_root(&self.runtimes_dir, &mut candidates);
        }

        // 4. Platform-standard JVM directories
        #[cfg(target_os = "windows")]
        {
            for root in [
                "C:\\Program Files\\Java",
                "C:\\Program Files\\Eclipse Adoptium",
                "C:\\Program Files\\Microsoft",
                "C:\\Program Files\\Zulu",
                "C:\\Program Files\\BellSoft",
                "C:\\Program Files (x86)\\Java",
            ] {
                self.collect_javas_in_root(Path::new(root), &mut candidates);
            }
        }

        #[cfg(target_os = "linux")]
        {
            for root in ["/usr/lib/jvm", "/usr/java", "/opt/java"] {
                self.collect_javas_in_root(Path::new(root), &mut candidates);
            }
        }

        #[cfg(target_os = "macos")]
        {
            self.collect_javas_in_root(
                Path::new("/Library/Java/JavaVirtualMachines"),
                &mut candidates,
            );
        }

        let mut seen_canonical = HashSet::new();
        let mut results = Vec::new();
        for cand in candidates {
            let canon = fs::canonicalize(&cand).unwrap_or(cand.clone());
            if !seen_canonical.insert(canon.clone()) {
                continue;
            }
            if let Ok(mut rt) = probe_java_executable(&cand) {
                rt.is_managed = canon.starts_with(
                    fs::canonicalize(&self.runtimes_dir)
                        .unwrap_or_else(|_| self.runtimes_dir.clone()),
                );
                results.push(rt);
            }
        }
        results.sort_by(|a, b| b.major.cmp(&a.major).then(a.path.cmp(&b.path)));
        results
    }

    fn collect_javas_in_root(&self, root: &Path, out: &mut HashSet<PathBuf>) {
        if !root.exists() {
            return;
        }
        let Ok(entries) = fs::read_dir(root) else {
            return;
        };
        for entry in entries.flatten() {
            let p = entry.path();
            if p.is_dir() {
                if let Some(exe) = java_binary_in_home(&p) {
                    out.insert(exe);
                }
                let contents_home = p.join("Contents").join("Home");
                if let Some(exe) = java_binary_in_home(&contents_home) {
                    out.insert(exe);
                }
                // Check one extra nesting level for archive extracts.
                if let Ok(sub_entries) = fs::read_dir(&p) {
                    for sub in sub_entries.flatten() {
                        if let Some(exe) = java_binary_in_home(&sub.path()) {
                            out.insert(exe);
                        }
                    }
                }
            }
        }
    }

    pub fn required_java_major(mc_version: &str, metadata_java_major: Option<u32>) -> u32 {
        if let Some(m) = metadata_java_major {
            return m;
        }
        // Fallback heuristic based on official Mojang requirements.
        let parts: Vec<u32> = mc_version
            .split(|c: char| !c.is_ascii_digit())
            .filter_map(|s| s.parse().ok())
            .collect();
        match (
            parts.first().copied(),
            parts.get(1).copied(),
            parts.get(2).copied(),
        ) {
            (Some(1), Some(minor), patch)
                if minor >= 21 || (minor == 20 && patch.unwrap_or(0) >= 5) =>
            {
                21
            }
            (Some(1), Some(minor), _) if minor >= 18 => 17,
            (Some(1), Some(17), _) => 16,
            (Some(maj), _, _) if maj >= 26 => 25,
            _ => 8,
        }
    }

    pub fn check_compatibility(
        &self,
        mc_version: &str,
        metadata_java_major: Option<u32>,
    ) -> JavaCompatibility {
        let required = Self::required_java_major(mc_version, metadata_java_major);
        let all = self.detect_runtimes();
        let compatible: Vec<JavaRuntime> = all
            .into_iter()
            .filter(|rt| {
                rt.is_64bit
                    && rt.major >= required
                    && (required > 8 || rt.major == 8 || rt.major <= 21)
            })
            .collect();
        let recommended = compatible
            .iter()
            .find(|r| r.major == required)
            .or_else(|| compatible.first())
            .map(|r| r.path.clone());
        let message = if recommended.is_some() {
            format!("Compatible 64-bit Java runtime found for Minecraft {mc_version} (requires Java {required}+).")
        } else {
            format!("No compatible Java {required}+ runtime detected. Install Eclipse Temurin {required} via Java Manager.")
        };
        JavaCompatibility {
            required_major: required,
            compatible_runtimes: compatible,
            recommended_path: recommended,
            message,
        }
    }

    pub fn validate_executable(path: &str) -> Result<JavaRuntime> {
        let p = Path::new(path);
        if !p.exists() {
            return Err(LauncherError::Java(format!(
                "Java executable does not exist: {path}"
            )));
        }
        probe_java_executable(p)
    }

    /// Queries Eclipse Adoptium API and downloads a managed Temurin JRE for the requested major version.
    pub async fn install_managed_runtime(
        &self,
        major: u32,
        downloader: &DownloadEngine,
        app: Option<&tauri::AppHandle>,
    ) -> Result<JavaRuntime> {
        let os = match mojang_os_name() {
            "osx" => "mac",
            other => other,
        };
        let arch = if cfg!(target_arch = "aarch64") {
            "aarch64"
        } else {
            "x64"
        };
        let api_url = format!(
            "https://api.adoptium.net/v3/assets/latest/{major}/hotspot?architecture={arch}&image_type=jre&os={os}&vendor=eclipse"
        );
        let resp = self.client.get(&api_url).send().await?;
        if !resp.status().is_success() {
            return Err(LauncherError::Java(format!(
                "Adoptium API returned HTTP {} for Java {major}",
                resp.status().as_u16()
            )));
        }
        let assets: Vec<AdoptiumAsset> = resp.json().await?;
        let asset = assets.into_iter().next().ok_or_else(|| {
            LauncherError::Java(format!("No Temurin Java {major} JRE found for {os}/{arch}"))
        })?;

        let target_dir = self.runtimes_dir.join(format!("temurin-{major}"));
        fs::create_dir_all(&target_dir)?;
        let archive_path = target_dir.join(&asset.binary.package.name);

        let _ = asset.binary.architecture;
        let _ = asset.binary.package.size;
        let _ = asset.version.openjdk_version;

        downloader
            .download_file(
                DownloadRequest {
                    label: format!("Eclipse Temurin Java {} ({})", asset.version.major, arch),
                    url: asset.binary.package.link,
                    dest_path: archive_path.clone(),
                    expected_hash: Some(asset.binary.package.checksum),
                },
                None,
                app,
            )
            .await?;

        // Extract zip archives directly using our safe extractor. For tar.gz on Linux/macOS, extract via tar crate/command.
        if archive_path.extension().and_then(|s| s.to_str()) == Some("zip") {
            crate::modules::launcher_core::safe_extract_zip(&archive_path, &target_dir, None)?;
        } else {
            #[cfg(unix)]
            {
                let status = Command::new("tar")
                    .arg("-xzf")
                    .arg(&archive_path)
                    .arg("-C")
                    .arg(&target_dir)
                    .status()?;
                if !status.success() {
                    return Err(LauncherError::Java(
                        "Failed to extract Temurin runtime archive".into(),
                    ));
                }
            }
            #[cfg(not(unix))]
            {
                return Err(LauncherError::Java(
                    "Unsupported runtime archive format".into(),
                ));
            }
        }
        let _ = fs::remove_file(&archive_path);

        let mut found = HashSet::new();
        self.collect_javas_in_root(&target_dir, &mut found);
        let exe = found.into_iter().next().ok_or_else(|| {
            LauncherError::Java("Extracted runtime did not contain a java executable".into())
        })?;
        let mut rt = probe_java_executable(&exe)?;
        rt.is_managed = true;
        Ok(rt)
    }
}

fn java_binary_in_home(home: &Path) -> Option<PathBuf> {
    let exe_name = if cfg!(target_os = "windows") {
        "java.exe"
    } else {
        "java"
    };
    let candidate = home.join("bin").join(exe_name);
    if candidate.is_file() {
        Some(candidate)
    } else {
        None
    }
}

fn probe_java_executable(path: &Path) -> Result<JavaRuntime> {
    let output = Command::new(path)
        .arg("-version")
        .output()
        .map_err(|e| LauncherError::Java(format!("Failed to execute {}: {e}", path.display())))?;
    let combined = format!(
        "{}\n{}",
        String::from_utf8_lossy(&output.stdout),
        String::from_utf8_lossy(&output.stderr)
    );
    parse_java_version_output(&path.to_string_lossy(), &combined)
}

pub fn parse_java_version_output(path: &str, text: &str) -> Result<JavaRuntime> {
    let ver_re = Regex::new(r#"version "([^"]+)""#).unwrap();
    let version = ver_re
        .captures(text)
        .and_then(|c| c.get(1))
        .map(|m| m.as_str().to_string())
        .ok_or_else(|| LauncherError::Java(format!("Could not parse Java version from {path}")))?;

    let major = if version.starts_with("1.") {
        version
            .split('.')
            .nth(1)
            .and_then(|s| s.parse::<u32>().ok())
            .unwrap_or(8)
    } else {
        version
            .split(|c: char| !c.is_ascii_digit())
            .next()
            .and_then(|s| s.parse::<u32>().ok())
            .unwrap_or(0)
    };

    let lower = text.to_ascii_lowercase();
    let vendor = if lower.contains("temurin") || lower.contains("adoptium") {
        "Eclipse Temurin"
    } else if lower.contains("corretto") {
        "Amazon Corretto"
    } else if lower.contains("zulu") {
        "Azul Zulu"
    } else if lower.contains("microsoft") {
        "Microsoft"
    } else if lower.contains("openjdk") {
        "OpenJDK"
    } else if lower.contains("hotspot") {
        "Oracle"
    } else {
        "Unknown"
    }
    .to_string();

    let is_64bit = lower.contains("64-bit") || lower.contains("aarch64") || lower.contains("amd64");
    let arch = if lower.contains("aarch64") || lower.contains("arm64") {
        "arm64"
    } else if is_64bit {
        "x64"
    } else {
        "x86"
    }
    .to_string();

    Ok(JavaRuntime {
        path: path.to_string(),
        version,
        major,
        vendor,
        arch,
        is_managed: false,
        is_64bit,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_java_21_and_java_8() {
        let out21 = r#"openjdk version "21.0.4" 2024-07-16
OpenJDK Runtime Environment Temurin-21.0.4+7 (build 21.0.4+7)
OpenJDK 64-Bit Server VM Temurin-21.0.4+7 (build 21.0.4+7, mixed mode, sharing)"#;
        let rt21 = parse_java_version_output("/usr/bin/java", out21).unwrap();
        assert_eq!(rt21.major, 21);
        assert_eq!(rt21.vendor, "Eclipse Temurin");
        assert!(rt21.is_64bit);

        let out8 = r#"java version "1.8.0_411"
Java(TM) SE Runtime Environment (build 1.8.0_411-b09)
Java HotSpot(TM) 64-Bit Server VM (build 25.411-b09, mixed mode)"#;
        let rt8 = parse_java_version_output("C:\\Java\\java.exe", out8).unwrap();
        assert_eq!(rt8.major, 8);
        assert_eq!(rt8.vendor, "Oracle");
    }
}
