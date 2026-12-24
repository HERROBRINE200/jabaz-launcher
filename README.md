# JABAZ Launcher

> **Your Minecraft. Your Rules. Your Ecosystem.**

JABAZ Launcher is an independent, modular Minecraft desktop launcher engineered with **Tauri 2**, **Rust**, **SQLite**, **React**, **TypeScript**, **Tailwind CSS**, and **Framer Motion**.

It is designed around strict frontend/backend security boundaries, legitimate Microsoft authentication with ownership verification, official Mojang/Fabric/Quilt/Forge/NeoForge endpoints, isolated game directories, SHA-1/SHA-256/SHA-512 verification, and a refined 3D glassmorphism dark interface.

---

## Key Features

- **Home Dashboard (`/home`)**: Live hardware telemetry via `sysinfo`, selected profile, large `PLAY` button, recent installations, download status, official manifest update notices, and crash alerts.
- **Official Authentication (`/accounts`)**: Legitimate Microsoft OAuth Device Code flow → Xbox Live → XSTS → Minecraft Services → `entitlements/mcstore` ownership verification → profile fetch. Zero passwords handled; tokens are encrypted in OS credential storage (`keyring` + AES-256-GCM fallback) and never exposed to frontend JavaScript.
- **Minecraft Installation Engine (`/versions`, `/installations`)**: Fetches official `version_manifest_v2.json`, supports **Vanilla**, **Fabric**, **Quilt**, **Forge**, and **NeoForge**, verifies SHA-1 hashes, extracts natives safely with zip-slip protection, repairs corrupted/missing files, and isolates every profile in its own directory.
- **Mod Manager (`/mods`)**: Real **Modrinth API v2** integration + configurable **CurseForge API v1** boundary. Supports search, category/version/loader filters, automatic required-dependency installation, enable/disable, update-all, removal, and conflict warnings.
- **Modpack Manager (`/modpacks`)**: Create custom modpacks, duplicate, safely import/export `.mrpack` (Modrinth) archives with hash verification and zip-slip guards, and import CurseForge `manifest.json` ZIPs.
- **Performance Lab (`/performance`)**: Low-End, Balanced, and High-Performance presets tuned to detected system RAM/CPU. Displays an exact before/after change diff before applying any JVM or memory flag.
- **JABAZ PvP Client Studio (`/pvp-client`)**: Fair-play, server-compliant Fabric client config editor (drag-and-drop HUD modules, crosshair designer, keystrokes layout, animations, keybinds, presets, JSON import/export) syncing directly to `config/jabaz-client.json`.
- **Java Manager (`/installations` → Java tab)**: Detects system & managed Java runtimes, checks compatibility against Minecraft metadata, and downloads official Eclipse Adoptium Temurin JREs with SHA-256 verification.
- **Resource Packs (`/resource-packs`) & Shaders (`/shaders`)**: `pack.mcmeta` version mapping, `pack.png` preview extraction, Modrinth shader search/install, and Iris/Oculus/OptiFine dependency checks.
- **Cosmetic Studio (`/cosmetics`)**: Custom cape import/preview with explicit local-vs-server visibility disclosures.
- **Server Manager (`/servers`)**: CRUD, favorites, JSON import/export, quick-connect launch, and genuine on-demand TCP **Server List Ping** status checks (never fabricated).
- **Replay & Screenshot Center (`/media`)**: Scans profile screenshots with live previews and organizes ReplayMod `.mcpr` archives separately from recording claims.
- **Download Center (`/downloads`)**: Concurrent async queue with retry backoff, HTTP `Range` resume, pause/cancel/retry, progress events, and hash verification.
- **Crash Analyzer (`/installations` → Crash Analyzer tab)**: Confidence-rated (`likely` / `possible` / `unknown`) local crash-report scanning and sanitized report export (never auto-uploads).
- **Settings (`/settings`) & Signed Updater (`/about`)**: Theme glass intensity, accent colors, reduced motion, release channels (`stable` / `beta` / `developer`), SQLite backup, cache clearing, and Ed25519 signature verification helper.

---

## Architecture Overview

```text
jabaz-launcher/
├── src/                        # React 18 + TypeScript + Tailwind CSS frontend
│   ├── assets/                 # Branding icon, hero backdrop, cape preview
│   ├── components/
│   │   ├── layout/             # Floating glass Sidebar & AppShell
│   │   └── ui/                 # GlassCard, Modal, EmptyState, ToastStack
│   ├── lib/                    # Typed Tauri IPC client & formatting helpers
│   ├── pages/                  # All 17 application routes
│   ├── store/                  # Zustand state store
│   └── types/                  # TypeScript IPC contracts
└── src-tauri/                  # Rust backend + Tauri 2 host
    ├── capabilities/           # Least-privilege Tauri v2 capability file
    ├── icons/                  # Multi-size PNG & Windows ICO bundle
    └── src/
        ├── commands.rs         # Validated Tauri IPC command layer
        ├── error.rs            # Sanitized error enum
        ├── state.rs            # AppState manager composition
        └── modules/            # 24 focused, documented backend modules
```

---

## Prerequisites & Development

- **Node.js** 20+ & **npm** 10+
- **Rust** 1.80+ & **Cargo**
- **Linux**: `libwebkit2gtk-4.1-dev`, `libgtk-3-dev`, `libayatana-appindicator3-dev`, `librsvg2-dev`, `libssl-dev`, `libsqlite3-dev`
- **Windows 10/11 (64-bit)**: WebView2 Runtime, MSVC C++ Build Tools, WiX/NSIS (handled automatically by Tauri bundler)

```bash
npm install
npm run build
npm test
cd src-tauri && cargo test
npm run tauri dev
```

See also:
- [docs/CONFIGURATION.md](docs/CONFIGURATION.md) — Microsoft OAuth Client ID, CurseForge API key, aur signed Ed25519 updater manifest setup
- [docs/WINDOWS_BUILD.md](docs/WINDOWS_BUILD.md) — GitHub Actions (`windows-latest`) & local Windows 10/11 build instructions
- [docs/TESTING_REPORT.md](docs/TESTING_REPORT.md) — Exact automated test results & release checklist
- [docs/SECURITY_AUDIT.md](docs/SECURITY_AUDIT.md) — Complete security audit findings & fixes
- [docs/KNOWN_LIMITATIONS.md](docs/KNOWN_LIMITATIONS.md) — Remaining external blockers & unexecuted E2E checks
- [CHANGELOG.md](CHANGELOG.md) — Detailed changelog
- `.github/workflows/windows-release.yml` — Automated Windows x64 NSIS installer & portable `.exe` build workflow

---

## Legal Notice

JABAZ Launcher is an independent project and is not affiliated with, endorsed by, or sponsored by Mojang AB, Microsoft Corporation, Modrinth, or CurseForge. All Minecraft assets are fetched directly from official endpoints and require verified game ownership.
