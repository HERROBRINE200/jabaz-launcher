# Configuration & External API Credentials

JABAZ Launcher does **not** hardcode third-party API keys or OAuth client secrets. All external credentials are configured cleanly by the user or distributor and stored encrypted in OS credential storage.

---

## 1. Microsoft OAuth (Required for Launching Minecraft)

JABAZ Launcher uses the official **Microsoft OAuth 2.0 Device Code Flow**:
1. Register an application in the [Microsoft Entra Admin Center](https://entra.microsoft.com/) (Azure AD).
2. Supported account types: **Personal Microsoft accounts only** (or organizational + personal).
3. Under **Authentication → Advanced settings**, enable **Allow public client flows**.
4. Grant delegated API permission if needed for Xbox Live sign-in (standard `XboxLive.signin offline_access` scope is requested automatically).
5. Copy the **Application (client) ID** (GUID).
6. Configure it either:
   - Inside JABAZ Launcher under **Accounts → Configure Client ID**, or
   - Via environment variable `JABAZ_MS_CLIENT_ID=<your-guid>`.

No client secret is required or requested. Passwords are never entered inside JABAZ Launcher.

---

## 2. CurseForge Core API (Optional)

Modrinth works immediately with zero API keys. To enable **CurseForge** mod search and integration:
1. Create an API key on the [CurseForge for Studios Console](https://console.curseforge.com/).
2. Open **Settings → Launcher → CurseForge Core API Integration**.
3. Paste your API key and click **Save Key**. It is saved directly to OS secure storage (`keyring` / encrypted vault), never written to SQLite in plaintext, and never exposed back to JavaScript.

---

## 3. Signed Launcher Updater (Optional)

To enable verified automatic update checks on `/about`:
1. Generate an **Ed25519** signing keypair offline (never commit the private key!).
2. Host a JSON manifest at an **HTTPS** endpoint matching `SignedUpdateManifest` v1:
   ```json
   {
     "format_version": 1,
     "channel": "stable",
     "version": "1.0.1",
     "published_at": "2026-12-25T00:00:00Z",
     "changelog": "Forge/NeoForge fixes and stability improvements.",
     "artifact_name": "JABAZ-Launcher-Setup-x64.exe",
     "artifact_url": "https://updates.example.com/JABAZ-Launcher-Setup-x64.exe",
     "expected_size_bytes": 12345678,
     "sha256": "<64-char lowercase sha256 hex>",
     "signature_hex": "<128-char Ed25519 signature hex over canonical string>"
   }
   ```
3. The Ed25519 signature must sign the exact canonical string:
   ```text
   v{format_version}|{channel}|{version}|{artifact_name}|{artifact_url}|{expected_size_bytes}|{sha256_lowercase}
   ```
4. Set the **HTTPS Manifest URL** under **Settings → General → Signed Update Manifest URL**.
5. Set the **64-hex Ed25519 Public Key** under **About → Set Release Public Key** (or `JABAZ_UPDATE_PUBKEY` env var).
6. Unsigned manifests, `http://` URLs, wrong channels, size mismatches, hash mismatches, invalid signatures, and downgrades are strictly rejected.

---

## 4. Isolated Data Directory Layout

By default, JABAZ Launcher stores all data separately from your vanilla `.minecraft` folder:
- **Windows**: `%APPDATA%\JABAZLauncher\`
- **Linux**: `~/.local/share/JABAZLauncher/`
- **macOS**: `~/Library/Application Support/JABAZLauncher/`

Subdirectories:
- `jabaz.db` — SQLite database (WAL mode, versioned migrations)
- `keystore.enc` — AES-256-GCM fallback vault (only used when native OS keyring daemon is unavailable)
- `minecraft/` — shared official versions, libraries, assets, and natives
- `instances/<profile-id>/` — strictly isolated profile game directories (`mods/`, `config/`, `resourcepacks/`, `shaderpacks/`, `saves/`, `screenshots/`, `replay_recordings/`)
- `runtimes/` — managed Eclipse Adoptium Temurin JREs
- `backups/` — automatic pre-delete profile zips, media backups, and database backups
- `cache/` — cached Mojang version JSON metadata
