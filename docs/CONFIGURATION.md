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

To enable automatic release checking on `/about`:
1. Host a JSON manifest at an HTTPS endpoint matching:
   ```json
   {
     "version": "1.0.1",
     "changelog": "Bug fixes and loader improvements.",
     "url": "https://updates.example.com/JABAZ-Launcher_1.0.1_x64-setup.exe",
     "sha256": "<64-char hex>",
     "signature": "<128-char Ed25519 signature hex>"
   }
   ```
2. Set the endpoint URL under **Settings → General → Signed Update Manifest URL**.
3. The backend verifies detached Ed25519 signatures via `UpdateManager::verify_ed25519_signature` before staging any update artifact.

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
