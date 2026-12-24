use crate::error::{LauncherError, Result};
use sha1::{Digest as Sha1Digest, Sha1};
use sha2::{Sha256, Sha512};
use std::fs::{self, File};
use std::io::{self, Read};
use std::path::{Component, Path, PathBuf};
use walkdir::WalkDir;
use zip::ZipArchive;

/// Maximum uncompressed bytes allowed when extracting a single archive (2 GiB)
/// to mitigate zip-bomb attacks.
pub const MAX_ARCHIVE_EXTRACTED_BYTES: u64 = 2 * 1024 * 1024 * 1024;

/// Maximum single file size inside an extracted archive (512 MiB).
pub const MAX_ARCHIVE_ENTRY_BYTES: u64 = 512 * 1024 * 1024;

/// Maximum number of entries allowed in a single archive to mitigate zip-bomb metadata exhaustion.
pub const MAX_ARCHIVE_ENTRIES: usize = 50_000;

/// Canonical directory layout for JABAZ Launcher.
/// Uses an isolated directory separate from the user's vanilla `.minecraft` folder.
#[derive(Debug, Clone)]
pub struct LauncherPaths {
    pub root: PathBuf,
    pub database: PathBuf,
    pub minecraft: PathBuf,
    pub versions: PathBuf,
    pub libraries: PathBuf,
    pub assets: PathBuf,
    pub natives: PathBuf,
    pub instances: PathBuf,
    pub runtimes: PathBuf,
    pub downloads: PathBuf,
    pub updates: PathBuf,
    pub backups: PathBuf,
    pub cache: PathBuf,
    pub logs: PathBuf,
    pub cosmetics: PathBuf,
    pub keystore: PathBuf,
}

impl LauncherPaths {
    /// Initializes launcher directories inside the OS-appropriate application data path
    /// (or an explicit custom root for isolated testing).
    pub fn from_root(root: PathBuf) -> Result<Self> {
        let paths = Self {
            database: root.join("jabaz.db"),
            minecraft: root.join("minecraft"),
            versions: root.join("minecraft").join("versions"),
            libraries: root.join("minecraft").join("libraries"),
            assets: root.join("minecraft").join("assets"),
            natives: root.join("minecraft").join("natives"),
            instances: root.join("instances"),
            runtimes: root.join("runtimes"),
            downloads: root.join("downloads"),
            updates: root.join("updates"),
            backups: root.join("backups"),
            cache: root.join("cache"),
            logs: root.join("logs"),
            cosmetics: root.join("cosmetics"),
            keystore: root.join("keystore.enc"),
            root,
        };
        paths.ensure_dirs()?;
        Ok(paths)
    }

    pub fn default_os() -> Result<Self> {
        let base = dirs::data_dir().ok_or_else(|| {
            LauncherError::Io("Could not locate OS application data directory".into())
        })?;
        Self::from_root(base.join("JABAZLauncher"))
    }

    pub fn ensure_dirs(&self) -> Result<()> {
        for dir in [
            &self.root,
            &self.minecraft,
            &self.versions,
            &self.libraries,
            &self.assets,
            &self.natives,
            &self.instances,
            &self.runtimes,
            &self.downloads,
            &self.updates,
            &self.backups,
            &self.cache,
            &self.logs,
            &self.cosmetics,
        ] {
            fs::create_dir_all(dir)?;
        }
        Ok(())
    }

    pub fn instance_dir(&self, profile_id: &str) -> Result<PathBuf> {
        let safe = sanitize_identifier(profile_id)?;
        let dir = self.instances.join(safe);
        ensure_under_root(&self.instances, &dir)?;
        Ok(dir)
    }
}

/// Validates that an identifier (profile id, version id, filename stem) contains no path separators or traversal.
pub fn sanitize_identifier(input: &str) -> Result<String> {
    let trimmed = input.trim();
    if trimmed.is_empty() {
        return Err(LauncherError::Validation(
            "Identifier cannot be empty".into(),
        ));
    }
    if trimmed.len() > 128 {
        return Err(LauncherError::Validation("Identifier is too long".into()));
    }
    if trimmed.contains("..")
        || trimmed.contains('/')
        || trimmed.contains('\\')
        || trimmed.contains('\0')
    {
        return Err(LauncherError::Security(format!(
            "Illegal path characters in identifier: {trimmed}"
        )));
    }
    Ok(trimmed.to_string())
}

/// Sanitizes an arbitrary filename while preserving extension.
pub fn sanitize_filename(name: &str) -> Result<String> {
    let base = Path::new(name)
        .file_name()
        .and_then(|s| s.to_str())
        .ok_or_else(|| LauncherError::Validation("Invalid filename".into()))?;
    let cleaned: String = base
        .chars()
        .map(|c| match c {
            '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*' | '\0' => '_',
            _ => c,
        })
        .collect();
    if cleaned.is_empty() || cleaned == "." || cleaned == ".." {
        return Err(LauncherError::Security("Unsafe filename rejected".into()));
    }
    Ok(cleaned)
}

/// Ensures an external URL strictly uses `https://`.
pub fn ensure_https_url(raw: &str) -> Result<url::Url> {
    let parsed = url::Url::parse(raw.trim())
        .map_err(|e| LauncherError::Validation(format!("Invalid URL: {e}")))?;
    if parsed.scheme() != "https" {
        return Err(LauncherError::Security(format!(
            "Insecure URL scheme '{}' rejected; HTTPS is required.",
            parsed.scheme()
        )));
    }
    Ok(parsed)
}

/// Guarantees that `candidate` resolves strictly inside `root` without escaping via `..` or symlinks.
pub fn ensure_under_root(root: &Path, candidate: &Path) -> Result<PathBuf> {
    for comp in candidate.components() {
        if matches!(comp, Component::ParentDir) {
            return Err(LauncherError::Security(
                "Path traversal component '..' is not allowed".into(),
            ));
        }
    }
    let root_norm = fs::canonicalize(root).unwrap_or_else(|_| root.to_path_buf());
    let candidate_norm = if candidate.exists() {
        fs::canonicalize(candidate)?
    } else {
        let mut ancestor = candidate;
        let mut tail = Vec::new();
        while !ancestor.exists() {
            if let Some(name) = ancestor.file_name() {
                tail.push(name.to_os_string());
            }
            match ancestor.parent() {
                Some(p) => ancestor = p,
                None => break,
            }
        }
        let mut resolved = fs::canonicalize(ancestor).unwrap_or_else(|_| ancestor.to_path_buf());
        for seg in tail.into_iter().rev() {
            resolved.push(seg);
        }
        resolved
    };

    if !candidate_norm.starts_with(&root_norm) {
        return Err(LauncherError::Security(format!(
            "Target path escapes allowed directory boundary: {}",
            candidate_norm.display()
        )));
    }
    Ok(candidate_norm)
}

/// Safely extracts a ZIP archive to `dest_dir` with zip-slip, symlink, and zip-bomb protection.
/// Optionally filters entries by `prefix` (e.g. `"overrides/"` for `.mrpack`).
pub fn safe_extract_zip(
    archive_path: &Path,
    dest_dir: &Path,
    strip_prefix: Option<&str>,
) -> Result<Vec<PathBuf>> {
    safe_extract_zip_with_options(archive_path, dest_dir, strip_prefix, false)
}

/// Safely extracts a ZIP archive with explicit overwrite control.
/// When `skip_existing` is true, pre-existing files are preserved rather than silently overwritten.
pub fn safe_extract_zip_with_options(
    archive_path: &Path,
    dest_dir: &Path,
    strip_prefix: Option<&str>,
    skip_existing: bool,
) -> Result<Vec<PathBuf>> {
    fs::create_dir_all(dest_dir)?;
    let file = File::open(archive_path)?;
    let mut archive = ZipArchive::new(file)?;
    if archive.len() > MAX_ARCHIVE_ENTRIES {
        return Err(LauncherError::Security(format!(
            "Archive contains too many entries ({} > {MAX_ARCHIVE_ENTRIES})",
            archive.len()
        )));
    }

    let mut extracted = Vec::new();
    let mut total_bytes: u64 = 0;

    for i in 0..archive.len() {
        let entry = archive.by_index(i)?;

        // Reject Unix symlinks inside ZIP archives to prevent symlink-escape attacks.
        let is_symlink = entry.is_symlink()
            || entry
                .unix_mode()
                .map(|m| (m & 0o170000) == 0o120000)
                .unwrap_or(false);
        if is_symlink {
            return Err(LauncherError::Security(format!(
                "Blocked symlink entry in archive: {}",
                entry.name()
            )));
        }

        let raw_name = entry.name().replace('\\', "/");

        let rel_path_str = match strip_prefix {
            Some(prefix) => {
                if !raw_name.starts_with(prefix) {
                    continue;
                }
                &raw_name[prefix.len()..]
            }
            None => raw_name.as_str(),
        };

        if rel_path_str.is_empty() {
            continue;
        }

        let rel_path = Path::new(rel_path_str);
        if rel_path.is_absolute()
            || rel_path_str.starts_with('/')
            || rel_path_str.contains('\0')
            || rel_path
                .components()
                .any(|c| matches!(c, Component::ParentDir | Component::Prefix(_)))
        {
            return Err(LauncherError::Security(format!(
                "Blocked unsafe archive entry: {raw_name}"
            )));
        }

        let target = dest_dir.join(rel_path);
        ensure_under_root(dest_dir, &target)?;

        if entry.is_dir() {
            fs::create_dir_all(&target)?;
            continue;
        }

        if skip_existing && target.exists() {
            continue;
        }

        if entry.size() > MAX_ARCHIVE_ENTRY_BYTES {
            return Err(LauncherError::Security(format!(
                "Archive entry exceeds maximum allowed size: {raw_name}"
            )));
        }

        if let Some(parent) = target.parent() {
            fs::create_dir_all(parent)?;
            // Re-verify containment after creating parent directories (symlink check).
            ensure_under_root(dest_dir, parent)?;
        }

        let mut out_file = File::create(&target)?;
        let mut limited = entry.take(MAX_ARCHIVE_ENTRY_BYTES + 1);
        let written = io::copy(&mut limited, &mut out_file)?;
        if written > MAX_ARCHIVE_ENTRY_BYTES {
            let _ = fs::remove_file(&target);
            return Err(LauncherError::Security(
                "Archive entry decompressed beyond limit".into(),
            ));
        }
        total_bytes = total_bytes.saturating_add(written);
        if total_bytes > MAX_ARCHIVE_EXTRACTED_BYTES {
            let _ = fs::remove_file(&target);
            return Err(LauncherError::Security(
                "Archive total extracted size exceeded safety limit".into(),
            ));
        }
        extracted.push(target);
    }

    Ok(extracted)
}

/// Computes lowercase hex SHA-1 hash of a file.
pub fn compute_sha1(path: &Path) -> Result<String> {
    let mut file = File::open(path)?;
    let mut hasher = Sha1::new();
    let mut buf = [0u8; 64 * 1024];
    loop {
        let n = file.read(&mut buf)?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
    }
    Ok(hex::encode(hasher.finalize()))
}

/// Computes lowercase hex SHA-256 hash of a file.
pub fn compute_sha256(path: &Path) -> Result<String> {
    let mut file = File::open(path)?;
    let mut hasher = Sha256::new();
    let mut buf = [0u8; 64 * 1024];
    loop {
        let n = file.read(&mut buf)?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
    }
    Ok(hex::encode(hasher.finalize()))
}

/// Computes lowercase hex SHA-512 hash of a file.
pub fn compute_sha512(path: &Path) -> Result<String> {
    let mut file = File::open(path)?;
    let mut hasher = Sha512::new();
    let mut buf = [0u8; 64 * 1024];
    loop {
        let n = file.read(&mut buf)?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
    }
    Ok(hex::encode(hasher.finalize()))
}

/// Verifies a file against an expected hex digest (SHA-1 = 40 chars, SHA-256 = 64 chars, SHA-512 = 128 chars).
pub fn verify_file_hash(path: &Path, expected_hex: &str) -> Result<()> {
    let expected = expected_hex.trim().to_ascii_lowercase();
    let actual = match expected.len() {
        40 => compute_sha1(path)?,
        64 => compute_sha256(path)?,
        128 => compute_sha512(path)?,
        _ => {
            return Err(LauncherError::Validation(format!(
                "Unsupported hash length: {}",
                expected.len()
            )))
        }
    };
    if actual != expected {
        return Err(LauncherError::HashMismatch { expected, actual });
    }
    Ok(())
}

/// Computes total size in bytes of a directory recursively.
pub fn dir_size_bytes(path: &Path) -> u64 {
    if !path.exists() {
        return 0;
    }
    WalkDir::new(path)
        .into_iter()
        .filter_map(|e| e.ok())
        .filter_map(|e| e.metadata().ok())
        .filter(|m| m.is_file())
        .map(|m| m.len())
        .sum()
}

/// Returns Mojang OS identifier (`windows`, `linux`, `osx`).
pub fn mojang_os_name() -> &'static str {
    if cfg!(target_os = "windows") {
        "windows"
    } else if cfg!(target_os = "macos") {
        "osx"
    } else {
        "linux"
    }
}

/// Returns Mojang architecture identifier (`x86_64`, `arm64`, `x86`).
pub fn mojang_arch() -> &'static str {
    if cfg!(target_arch = "aarch64") {
        "arm64"
    } else if cfg!(target_arch = "x86") {
        "x86"
    } else {
        "x86_64"
    }
}

/// Returns OS classpath separator (`;` on Windows, `:` on Unix).
pub fn classpath_separator() -> &'static str {
    if cfg!(target_os = "windows") {
        ";"
    } else {
        ":"
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    use tempfile::tempdir;
    use zip::write::SimpleFileOptions;

    #[test]
    fn rejects_path_traversal() {
        let dir = tempdir().unwrap();
        let bad = dir.path().join("../outside.txt");
        assert!(ensure_under_root(dir.path(), &bad).is_err());
        assert!(sanitize_identifier("../evil").is_err());
        assert!(sanitize_identifier("foo/bar").is_err());
        assert!(sanitize_identifier("profile-1").is_ok());
    }

    #[test]
    fn enforces_https_only_urls() {
        assert!(ensure_https_url("https://example.com/app.exe").is_ok());
        assert!(ensure_https_url("http://example.com/app.exe").is_err());
        assert!(ensure_https_url("file:///etc/passwd").is_err());
    }

    #[test]
    fn zip_slip_entry_is_blocked() {
        let dir = tempdir().unwrap();
        let zip_path = dir.path().join("bad.zip");
        let file = File::create(&zip_path).unwrap();
        let mut writer = zip::ZipWriter::new(file);
        writer
            .start_file("../../escape.txt", SimpleFileOptions::default())
            .unwrap();
        writer.write_all(b"pwned").unwrap();
        writer.finish().unwrap();

        let extract_dir = dir.path().join("out");
        let res = safe_extract_zip(&zip_path, &extract_dir, None);
        assert!(matches!(res, Err(LauncherError::Security(_))));
    }

    #[test]
    fn zip_symlink_entry_is_blocked() {
        let dir = tempdir().unwrap();
        let zip_path = dir.path().join("symlink.zip");
        let file = File::create(&zip_path).unwrap();
        let mut writer = zip::ZipWriter::new(file);
        writer
            .add_symlink("evil_link", "/etc/passwd", SimpleFileOptions::default())
            .unwrap();
        writer.finish().unwrap();

        let extract_dir = dir.path().join("out");
        let res = safe_extract_zip(&zip_path, &extract_dir, None);
        assert!(matches!(res, Err(LauncherError::Security(_))));
    }

    #[test]
    fn safe_zip_preserves_existing_when_skip_existing_true() {
        let dir = tempdir().unwrap();
        let zip_path = dir.path().join("good.zip");
        let file = File::create(&zip_path).unwrap();
        let mut writer = zip::ZipWriter::new(file);
        writer
            .start_file("overrides/config/test.json", SimpleFileOptions::default())
            .unwrap();
        writer.write_all(br#"{"from":"zip"}"#).unwrap();
        writer.finish().unwrap();

        let extract_dir = dir.path().join("out");
        fs::create_dir_all(extract_dir.join("config")).unwrap();
        fs::write(extract_dir.join("config/test.json"), r#"{"from":"user"}"#).unwrap();

        let files =
            safe_extract_zip_with_options(&zip_path, &extract_dir, Some("overrides/"), true)
                .unwrap();
        assert_eq!(files.len(), 0);
        assert_eq!(
            fs::read_to_string(extract_dir.join("config/test.json")).unwrap(),
            r#"{"from":"user"}"#
        );
    }

    #[test]
    fn safe_zip_extracts_cleanly() {
        let dir = tempdir().unwrap();
        let zip_path = dir.path().join("good.zip");
        let file = File::create(&zip_path).unwrap();
        let mut writer = zip::ZipWriter::new(file);
        writer
            .start_file("overrides/config/test.json", SimpleFileOptions::default())
            .unwrap();
        writer.write_all(br#"{"ok":true}"#).unwrap();
        writer.finish().unwrap();

        let extract_dir = dir.path().join("out");
        let files = safe_extract_zip(&zip_path, &extract_dir, Some("overrides/")).unwrap();
        assert_eq!(files.len(), 1);
        assert_eq!(
            fs::read_to_string(extract_dir.join("config/test.json")).unwrap(),
            r#"{"ok":true}"#
        );
    }

    #[test]
    fn hash_verification_detects_tampering() {
        let dir = tempdir().unwrap();
        let p = dir.path().join("sample.bin");
        fs::write(&p, b"jabaz").unwrap();
        let sha256 = compute_sha256(&p).unwrap();
        assert!(verify_file_hash(&p, &sha256).is_ok());
        let bad = "0".repeat(64);
        assert!(matches!(
            verify_file_hash(&p, &bad),
            Err(LauncherError::HashMismatch { .. })
        ));
    }
}
