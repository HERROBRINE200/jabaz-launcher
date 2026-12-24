# JABAZ Launcher — Testing Report (Hinglish)

**Date:** 2026-12-24  
**Environment:** Ubuntu 24.04 x86_64 Linux, Rust 1.100.0, Node.js 22.23.5, Tauri 2.13.1

---

## 1. Automated Verification Matrix

| Check / Suite | Command | Status | Exact Result |
| :--- | :--- | :--- | :--- |
| TypeScript Strict Check + Vite Build | `npm run build` | **PASS** | 0 errors; lazy-loaded chunks built into `dist/` |
| Frontend Unit & Route Tests | `npm test` (Vitest + RTL) | **PASS** | 2/2 passed (formatters + all 17 lazy routes) |
| Rust Formatting | `cargo fmt --all -- --check` | **PASS** | 0 formatting diffs |
| Rust Clippy (Strict) | `cargo clippy --all-targets --all-features -- -D warnings` | **PASS** | 0 errors, 0 warnings |
| Rust Unit Tests | `cargo test --all` | **PASS** | **23/23 passed** in `0.14s` (`lib` + `main` + doc-tests) |
| Full Tauri Desktop Binary (Linux) | `cargo build` | **PASS** | Linked cleanly after all production audit fixes |
| Tauri Environment Check | `npx tauri info` | **PASS** | Tauri 2.13.1, webkit2gtk-4.1 2.52.6, Rust 1.100.0 |

### Saare 23 Passing Rust Unit Tests
1. `error::tests::serializes_ipc_errors_with_stable_codes` — IPC error JSON `code` + sanitized `message`
2. `modules::authentication_manager::tests::maps_all_known_xsts_error_codes` — XSTS `XErr` codes mapping
3. `modules::authentication_manager::tests::validates_client_id_guid_and_never_exposes_tokens` — GUID check + zero token leakage
4. `modules::crash_analyzer::tests::diagnoses_common_crash_signatures_honestly` — OOM detection + unknown honesty fallback
5. `modules::database::tests::migrations_create_all_required_tables` — all 14 SQLite tables verified
6. `modules::download_engine::tests::rejects_insecure_http_downloads_and_persists_cancel` — HTTPS-only + cancel persistence
7. `modules::java_manager::tests::parses_java_21_and_java_8` — Temurin 21 & Oracle 8 parsing
8. `modules::launcher_core::tests::enforces_https_only_urls` — rejects `http://` & `file://`
9. `modules::launcher_core::tests::hash_verification_detects_tampering` — SHA-256 mismatch detection
10. `modules::launcher_core::tests::rejects_path_traversal` — `..` and illegal identifier separators blocked
11. `modules::launcher_core::tests::safe_zip_extracts_cleanly` — valid `overrides/` extraction
12. `modules::launcher_core::tests::safe_zip_preserves_existing_when_skip_existing_true` — user files never overwritten
13. `modules::launcher_core::tests::zip_slip_entry_is_blocked` — `../../escape.txt` blocked
14. `modules::launcher_core::tests::zip_symlink_entry_is_blocked` — actual ZIP symlink (`add_symlink`) blocked via `entry.is_symlink()`
15. `modules::minecraft_manager::tests::substitutes_modern_and_legacy_arguments_with_rules` — structured + legacy args + OS/feature rules + vars
16. `modules::minecraft_manager::tests::builds_forge_launch_spec_with_library_directory_and_deduped_classpath` — Forge `BootstrapLauncher`, `-DlibraryDirectory`, Maven artifact deduplication
17. `modules::modpack_manager::tests::mrpack_import_rolls_back_on_zip_slip_override` — strict rollback deletes orphaned profile & DB rows
18. `modules::modpack_manager::tests::mrpack_import_succeeds_and_extracts_overrides_and_client_overrides` — both `overrides/` & `client-overrides/` extracted
19. `modules::neoforge_manager::tests::maps_mc_version_to_neoforge_prefix` — `1.21.1` → `21.1.`, `1.21` → `21.0.`
20. `modules::profile_manager::tests::profile_crud_clone_and_backup_delete` — CRUD, clone, default promotion, auto-zip backup
21. `modules::update_manager::tests::verifies_signed_manifest_and_rejects_tampering_and_downgrades` — canonical Ed25519 signature, URL tamper rejection, HTTP rejection, downgrade rejection
22. `modules::version_manager::tests::converts_maven_coordinates_and_rules` — Maven coords & dedup key & OS rules
23. `modules::version_manager::tests::merges_forge_neoforge_fabric_and_quilt_inheritance_chains` — Vanilla + Fabric + Forge + NeoForge + Quilt inheritance merging

---

## 2. Final Release Checklist (Honest Status)

| Item | Status | Note |
| :--- | :--- | :--- |
| Frontend build (`npm run build`) | **PASS** | Lazy-loaded 17 routes bundled cleanly |
| Frontend tests (`npm test`) | **PASS** | 2/2 passed |
| Rust formatting (`cargo fmt --check`) | **PASS** | Clean |
| Rust Clippy (`-D warnings`) | **PASS** | 0 errors, 0 warnings |
| Rust unit tests (`cargo test --all`) | **PASS** | 23/23 passed |
| Tauri Linux compilation (`cargo build`) | **PASS** | Linked cleanly |
| Vanilla / Fabric / Forge / NeoForge / Quilt metadata & launch spec | **PASS (unit)** | Inheritance, deduped classpath, modern+legacy args verified |
| Modpack import rollback & zip-slip/symlink protection | **PASS (unit)** | Both rollback and valid override extraction verified |
| Signed updater Ed25519 + HTTPS + downgrade guard | **PASS (unit)** | Canonical signature verified |
| Security audit | **PASS** | Documented in [SECURITY_AUDIT.md](SECURITY_AUDIT.md) |
| Live Microsoft OAuth login | **NOT RUN** | Requires user Entra Client ID + valid account |
| Live Vanilla / Fabric / Forge / NeoForge / Quilt GUI launch | **NOT RUN** | Headless Linux container (no display / Microsoft session) |
| Live CurseForge mod downloads | **NOT RUN** | Requires user CurseForge Core API key |
| Windows Installer (`JABAZ-Launcher-Setup-x64.exe`) | **BLOCKED (Linux env)** | Windows MSVC toolchain required; ready GitHub Actions workflow in `.github/workflows/windows-release.yml` |
| Portable EXE (`JABAZ-Launcher-Portable-x64.exe`) | **BLOCKED (Linux env)** | Generated automatically by `.github/workflows/windows-release.yml` on `windows-latest` |
| Windows installer launch test | **NOT RUN** | Pending Windows CI artifact |
| Documentation updated | **PASS** | README, CONFIGURATION, WINDOWS_BUILD, TESTING_REPORT, CHANGELOG, SECURITY_AUDIT, KNOWN_LIMITATIONS |
