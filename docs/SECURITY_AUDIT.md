# Security Audit — JABAZ Launcher

**Audit Date:** 2026-12-24  
**Scope:** Rust backend (`src-tauri/src/`), Tauri IPC boundary & capabilities, SQLite layer, frontend (`src/`), external APIs, archive extraction, update pipeline.

---

## Findings & Remediations

| Severity | Area | Finding | Status | Fix Applied |
| :--- | :--- | :--- | :--- | :--- |
| **HIGH** | `modpack_manager.rs` | `safe_extract_zip()` errors were silently discarded (`let _ =`) for `overrides/` and `client-overrides/`, risking partial or tampered imports. | **FIXED** | All extraction errors now propagate, rollback deletes orphaned profile/directory, and `skip_existing = true` protects user data. |
| **HIGH** | `launcher_core.rs` | ZIP archives could contain Unix symlink entries (`0o120000`) or excessive metadata entries. | **FIXED** | Added symlink mode check, `MAX_ARCHIVE_ENTRIES = 50_000` cap, and post-mkdir canonical containment verification. |
| **HIGH** | `update_manager.rs` | Update checker accepted unsigned JSON metadata without canonical manifest signing, exact size check, HTTPS-only guard, or downgrade protection. | **FIXED** | Implemented `SignedUpdateManifest` canonical payload with detached Ed25519 verification, HTTPS-only enforcement, exact size + SHA-256 verification, downgrade guard, staging directory, and rollback marker. |
| **MEDIUM** | `download_engine.rs` | HTTP (`http://`) URLs were accepted and completed file length was not double-checked against `Content-Length`. | **FIXED** | Switched to `ensure_https_url()` and added strict `downloaded == expected_len` verification before renaming `.part` file. |
| **MEDIUM** | `commands.rs` | `open_folder_in_os` did not reject non-directory files or null bytes. | **FIXED** | Enforced null-byte rejection, `is_dir()` check, and `fs::canonicalize()` before spawning OS file manager. |
| **MEDIUM** | `mod_manager.rs` | `remove_mod` did not verify path containment inside `mods/` or back up removed JARs. | **FIXED** | Added `ensure_under_root()` check and automatic backup copy to `.jabaz_backups/mods/`. |
| **MEDIUM** | `minecraft_manager.rs` | Quick-connect server argument lacked whitespace/delimiter validation. | **FIXED** | Added `sanitize_quick_connect()` rejecting whitespace, null bytes, and `;`. |

---

## Verified Security Controls

- **Zero hardcoded secrets**: No OAuth client secrets, API keys, or production signing keys embedded anywhere in source.
- **Token isolation**: Microsoft refresh tokens, Minecraft access tokens, and Xbox `xuid` live exclusively inside `SecureStorage` (OS keyring with AES-256-GCM fallback + `zeroize` on drop). `AccountSummary` IPC payloads never include tokens.
- **Sanitized errors**: `reqwest::Error::without_url()` strips query strings before serializing errors across IPC.
- **Ownership enforcement**: `entitlements/mcstore` check is mandatory and never bypassed.
- **CSP & Least Privilege**: Strict `tauri.conf.json` CSP and minimal `capabilities/default.json` permissions (`core:default`, `dialog:default`, `opener:default`).
- **No cheat modules**: JABAZ PvP Client Studio contains strictly fair-play client-side HUD/visual settings.
- **No unsafe shell interpolation**: Java, OS file openers, and loader installers are spawned via typed `Command::new().arg(...)` arrays, never via `sh -c` or `cmd /C`.

---

## Residual Recommendations (Pre-Public Release)

1. Sign Windows installers and portable `.exe` with an EV/OV code-signing certificate via `signtool.exe` to prevent SmartScreen warnings.
2. Generate your production Ed25519 keypair offline (never commit the private key!) and embed/distribute only the 64-hex public key.
3. Rotate CurseForge / Entra credentials appropriately if ever tested in shared environments.
