# Known Limitations & External Blockers — JABAZ Launcher

1. **Windows EXE / NSIS Installer Not Built Inside Linux Sandbox**
   - Ye environment **Ubuntu 24.04 x86_64 Linux** hai. Genuine Windows WebView2 + MSVC NSIS installer aur portable `.exe` Linux se direct cross-compile nahi hote (native `windows-native` keyring aur WebView2 SDK MSVC toolchain chahiye).
   - **Solution provided:** Complete GitHub Actions workflow `.github/workflows/windows-release.yml` ready hai jo `windows-latest` runner par actual `JABAZ-Launcher-Setup-x64.exe`, `JABAZ-Launcher-Portable-x64.exe`, aur `SHA256SUMS.txt` banata hai aur `release/windows/` artifacts upload karta hai.

2. **Live Microsoft OAuth Sign-In (`NOT RUN`)**
   - Official Microsoft Entra / Azure AD Client ID user ko register karna padega (`JABAZ_MS_CLIENT_ID` ya **Accounts → Configure Client ID**). Bina valid Client ID aur Microsoft account owning Minecraft: Java Edition ke live sign-in execute nahi kiya ja sakta.

3. **Real Minecraft GUI End-to-End Launch (`NOT RUN`)**
   - Headless Linux container mein GUI display aur authenticated Microsoft account available nahi hai, isliye Vanilla / Fabric / Forge / NeoForge / Quilt ke actual game window startup tests mark kiye gaye hain `NOT RUN`.
   - Backend metadata merging, inheritance chains, structured + legacy argument substitution, deduplicated classpath, aur launch command generation **unit tests se verify ho chuke hain**.

4. **CurseForge Core API (`NOT RUN` without API key)**
   - CurseForge API v1 integration aur encrypted API key storage ready hai, lekin live search/download test ke liye user ki official CurseForge API key zaroori hai. Individual mod authors ke third-party download restrictions respect kiye jaate hain.

5. **Production Auto-Update Server & Signing Key**
   - Signed Ed25519 manifest verification, HTTPS-only enforcement, SHA-256 + exact size check, downgrade protection, safe staging, aur rollback marker complete hain.
   - Koi dummy production signing key invent nahi ki gayi hai — real release se pehle apna Ed25519 keypair generate karke manifest URL aur public key configure karni hogi.

6. **Custom Capes Multiplayer Visibility**
   - Cosmetic Studio mein imported custom capes **local preview** hain. Doosre multiplayer players ko cape dikhne ke liye official Mojang cape ya supported cosmetic sync mod required hai (UI mein ye clearly bataya gaya hai).

7. **Companion In-Game PvP Fabric Mod**
   - Launcher ke andar poora PvP Client Studio HUD editor, presets, aur `config/jabaz-client.json` writer included hai. Companion in-game Fabric rendering JAR ek separate Minecraft mod project hai aur is desktop launcher repo mein bundled nahi hai.
