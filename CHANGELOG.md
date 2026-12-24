# Changelog — JABAZ Launcher

## [1.2.0] — Native Discord Rich Presence (RPC) (2026-12-24)

### Added
- **Native Rust Discord Rich Presence (`discord_rpc.rs`)**: Zero-dependency cross-platform Discord IPC client supporting **Windows Named Pipes** (`\\.\pipe\discord-ipc-0..9`) and **Unix sockets** (`discord-ipc-0..9`).
- **Live Activity Switching**:
  - Automatically displays launcher activity (`In Launcher`, `Browsing Mods`, `Customizing PvP HUD`, `3D Cosmetic Studio`, etc.) while open.
  - Automatically switches to **`Playing <Profile Name>`** / **`Minecraft <version> (<loader>)`** with a live elapsed timer when Minecraft launches, and resets back to idle when the game closes.
- **Settings → Discord RPC Tab**:
  - Live **Discord Profile Card Preview** showing icon, `JABAZ Launcher`, profile status, and elapsed timer.
  - Toggles for enabling RPC, showing active profile/version, and showing idle launcher status.
  - Inline 3-step Discord Developer Portal setup guide (Application ID + `jabaz_logo` image asset upload), plus **`Reconnect & Test`** button and live connection status indicator.
- **Backwards-compatible Settings**: All new `discord_rpc_*` fields use `#[serde(default)]` so existing `v1.0.0` / `v1.1.0` SQLite settings upgrade without data loss.

## [1.1.0] — 3D Player Showcase, UI Overhaul & Microsoft Login UX Fix (2026-12-24)

### Added
- **Interactive 3D Minecraft Player (`MinecraftPlayer3D.tsx`)**: Pure-CSS 60fps 3D character viewer with UV-mapped 64×64 skins, drag-to-rotate 360°, auto-turntable toggle, `Idle` / `Walk` / `Wave` poses, animated flowing **JABAZ Obsidian Prism Cape**, illuminated obsidian pedestal, and built-in default **JABAZ Cyber Skin**.
- **Supercharged Play Command Center (`PlayPage.tsx`)**: Large 3D player stage, shimmer `PLAY NOW` hero button, **4-point Pre-Launch Readiness Checklist** (Microsoft Account, Version, Java Compatibility, RAM), RAM heap gauge, instant-join server pills, utility action dock (Open Folder, Repair, Mods, Perf Lab, PvP HUD), and searchable/filterable Live Game Console with copy button.
- **Upgraded Home Dashboard (`HomePage.tsx`)**: Live mini 3D player avatar preview, radial SVG telemetry rings (CPU / RAM / Disk), total playtime readout, and quick-launch feature dock.
- **3D Cosmetic Studio (`CosmeticsPage.tsx`)**: Preview custom PNG skins (local preview only) and custom capes together on the live 3D player model.
- **Microsoft Login Cancellation & Diagnostics (`authentication_manager.rs`, `AccountsPage.tsx`)**:
  - Added `cancel_microsoft_login` IPC command with `CancellationToken` to immediately stop polling when modal closes.
  - Decoded exact Microsoft OAuth error codes (`invalid_client`, `unauthorized_client`, `invalid_scope`, `access_denied`, `expired_token`) into clear Hinglish error messages.
  - Implemented persistent `slow_down` interval backoff per RFC 8628.
  - Added inline step-by-step **Azure Entra Client ID Setup Wizard** right inside `AccountsPage` with 1-click code copy button.

## [1.0.0] — Production Audit & Release Preparation (2026-12-24)

### Fixed
- **Minecraft Launch Engine (`minecraft_manager.rs`, `version_manager.rs`)**
  - Fixed missing **Forge** and **NeoForge** metadata resolution in `launch_profile()`.
  - Added recursive `inheritsFrom` chain resolution with cycle detection (`resolve_metadata_chain` + `merge_metadata_chain`).
  - Added full modern structured `arguments.jvm` / `arguments.game` rule evaluation AND legacy `minecraftArguments` (pre-1.13) support.
  - Added full placeholder substitution: `${auth_player_name}`, `${auth_uuid}`, `${auth_access_token}`, `${user_type}`, `${version_name}`, `${game_directory}`, `${assets_root}`, `${assets_index_name}`, `${natives_directory}`, `${library_directory}`, `${classpath}`, `${classpath_separator}`, `${launcher_name}`, `${launcher_version}`, `${version_type}`, `${resolution_width}`, `${resolution_height}`, `${clientid}`, `${auth_xuid}`.
  - Added Log4j2 `logging.client` download and `-Dlog4j.configurationFile` argument wiring.
  - Fixed classpath deduplication to key by Maven `group:artifact[:classifier]` so loader libraries cleanly override older vanilla versions.
  - Normalized architecture rule matching (`amd64`/`x64`/`x86_64`, `aarch64`/`arm64`) and added optional `os.version` regex support.
  - Added explicit Java major-version validation even when a user overrides `java_path`.
- **Modpack Import (`modpack_manager.rs`)**
  - Removed silent `let _ = safe_extract_zip(...)` error swallowing for `overrides/` and `client-overrides/`.
  - Added full rollback cleanup deleting orphaned SQLite profile rows & directories on extraction or download failure.
  - Switched override extraction to `skip_existing = true` so pre-existing user data is never silently overwritten.
  - Added `modpack:import-progress` event reporting.
- **Mod Removal (`mod_manager.rs`)**
  - Added path boundary verification (`ensure_under_root`) and automatic pre-delete backup copy to `.jabaz_backups/mods/`.
- **Download Engine (`download_engine.rs`)**
  - Enforced strict **HTTPS-only** download URLs.
  - Added exact `Content-Length` / `Content-Range` size check before finalizing downloaded files.

### Security
- **ZIP Extraction (`launcher_core.rs`)**: Added Unix symlink blocking (`0o120000`), entry count cap (`MAX_ARCHIVE_ENTRIES = 50_000`), post-`create_dir_all` containment re-check, and overwrite protection option.
- **Signed Auto-Updater (`update_manager.rs`)**: Completed canonical signed manifest v1 format (`SignedUpdateManifest`), strict HTTPS-only URLs, detached Ed25519 signature check, exact size + SHA-256 verification, downgrade prevention, safe staging directory (`updates/`), and `rollback_state.json` recovery marker.
- **Folder Opener (`commands.rs`)**: Hardened `open_folder_in_os` to reject null bytes, non-existent paths, and non-directories, using canonicalized paths.
- **Auth (`authentication_manager.rs`)**: Preserved optional Xbox `xuid` strictly in encrypted backend `SecureStorage` (never exposed to frontend JS). Extracted testable `map_xsts_error()`.

### Performance & UX
- Converted all 17 routes in `src/App.tsx` to `React.lazy()` + `<Suspense>` with skeleton fallbacks to reduce startup load and memory on low-end Windows PCs.
- Added Ed25519 release public key configuration modal & verification badge in `AboutPage.tsx`.
- Added Hinglish user-facing toast notifications for key error/success flows.

### Release Engineering
- Added `.gitignore` and git baseline commit before audit changes.
- Added GitHub Actions Windows x64 workflow (`.github/workflows/windows-release.yml`) generating NSIS installer, portable `.exe`, and `SHA256SUMS.txt`.
