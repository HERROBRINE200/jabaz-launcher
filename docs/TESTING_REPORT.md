# JABAZ Launcher — Testing Report & Known Limitations

## 1. Automated Verification Summary

| Suite | Command | Result | Details |
| :--- | :--- | :--- | :--- |
| TypeScript Strict Check | `tsc --noEmit` | **PASS** | 0 errors across all 17 routes, store, types, and IPC wrapper |
| Vite Production Bundle | `vite build` | **PASS** | Frontend assets bundled into `dist/` cleanly |
| Frontend Unit & Route Tests | `npm test` (Vitest + RTL) | **PASS** | 2/2 passed — verified formatters and all 17 navigation routes |
| Rust Backend Compilation | `cargo test --lib` | **PASS** | 0 errors, 0 warnings across all 24 backend modules |
| Rust Unit Tests | `cargo test --lib` | **PASS** | 10/10 passed in 0.04s |
| Full Tauri Desktop Binary | `cargo build` | **PASS** | Linked `target/debug/jabaz-launcher` with 0 errors, 0 warnings |

### Passing Rust Unit Tests
1. `modules::launcher_core::tests::rejects_path_traversal` — blocks `..` and illegal identifier separators
2. `modules::launcher_core::tests::zip_slip_entry_is_blocked` — rejects `../../escape.txt` inside archives
3. `modules::launcher_core::tests::safe_zip_extracts_cleanly` — safely extracts `overrides/` entries
4. `modules::database::tests::migrations_create_all_required_tables` — verifies all 14 SQLite tables exist
5. `modules::version_manager::tests::converts_maven_coordinates_and_rules` — validates Maven coordinates & Mojang OS rule engine
6. `modules::neoforge_manager::tests::maps_mc_version_to_neoforge_prefix` — verifies `1.21.1` → `21.1.`, `1.21` → `21.0.`
7. `modules::java_manager::tests::parses_java_21_and_java_8` — parses Temurin Java 21 & Oracle Java 8 outputs
8. `modules::profile_manager::tests::profile_crud_clone_and_backup_delete` — validates create, clone, default flag, and auto-zip backup on delete
9. `modules::crash_analyzer::tests::diagnoses_common_crash_signatures_honestly` — checks `likely` OOM detection and `unknown` honesty fallback
10. `modules::update_manager::tests::verifies_valid_and_rejects_tampered_ed25519_signatures` — verifies valid Ed25519 signatures and rejects tampered payloads

---

## 2. Security Verification Highlights

- **Zero hardcoded credentials**: Microsoft Entra Client ID and CurseForge Core API key are user-configurable and never hardcoded.
- **Token isolation**: OAuth refresh tokens and Minecraft access tokens are stored exclusively via `SecureStorage` (OS keyring with AES-256-GCM fallback) and are never serialized to frontend JavaScript.
- **Sanitized IPC errors**: `reqwest::Error` strips query URLs before crossing the IPC boundary.
- **Zip-slip & zip-bomb mitigation**: `safe_extract_zip` enforces canonical containment, rejects `..` / absolute paths / null bytes, and caps single-entry (512 MiB) and total extracted bytes (2 GiB).
- **Least-privilege Tauri v2 capabilities**: `capabilities/default.json` grants only `core:default`, `dialog:default`, and `opener:default`.
- **No cheat features**: JABAZ PvP Client Studio contains strictly client-side HUD, crosshair, keystrokes, animation, and keybind configuration.

---

## 3. Known Limitations & Remaining Environment Requirements

1. **Windows Installer (`.exe` / `.msi`) & Portable Build**: This project was built and verified inside an Ubuntu 24.04 Linux environment. Producing the native Windows NSIS installer and portable `.exe` requires running `npx tauri build --target x86_64-pc-windows-msvc` on Windows 10/11 (or via the included GitHub Actions workflow in [WINDOWS_BUILD.md](WINDOWS_BUILD.md)).
2. **Microsoft OAuth Live Sign-In**: Real sign-in uses the official Microsoft Device Code Flow and Xbox Live/XSTS/Minecraft Services APIs. To complete live authentication, configure an Azure AD / Microsoft Entra desktop app Client ID (`JABAZ_MS_CLIENT_ID` or in **Accounts → Configure Client ID**) and sign in with an account owning Minecraft: Java Edition.
3. **CurseForge Core API**: Optional integration is implemented with secure key storage; live CurseForge searches require your own CurseForge Core API key. Third-party download restrictions imposed by individual mod authors are respected.
4. **Live Update Server**: Signed Ed25519 verification and release channels (`stable` / `beta` / `developer`) are implemented; live update checks report `not_configured` until you host and configure your HTTPS update manifest URL.
5. **Custom Cosmetics Visibility**: Imported custom capes render locally in Cosmetic Studio and explicitly disclose that multiplayer visibility requires a supported cosmetic sync mod or official Mojang cape.
6. **Live Minecraft Process Execution**: End-to-end launching of a full Minecraft GUI window was not executed in this headless container (no authenticated Microsoft session or desktop display). Launch argument compilation, classpath construction, natives extraction, and process spawning with live stdout/stderr streaming are implemented in `src-tauri/src/modules/minecraft_manager.rs`.
7. **In-Game JABAZ PvP Fabric Mod**: The launcher provides the complete PvP Client Studio editor, preset persistence, and `config/jabaz-client.json` writer; the companion Fabric in-game rendering JAR is a separate runtime artifact not bundled inside this desktop launcher repository.
