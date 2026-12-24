# Windows 10/11 Build Instructions (Installer & Portable)

JABAZ Launcher Windows 10 aur Windows 11 (x86_64) ko **Tauri 2 + WebView2** ke through target karta hai.

---

## Option A — GitHub Actions (`windows-latest`) CI Build (Recommended jab aap Linux par ho)

Is repository mein ready-to-use Windows CI workflow add kar diya gaya hai:
`.github/workflows/windows-release.yml`

### Steps:
1. Repository ko GitHub par push karo (`main` branch ya `v1.0.0` tag).
2. GitHub repo → **Actions** tab → **Build Windows Installer & Portable Release** select karo.
3. **Run workflow** click karo (ya `git tag v1.0.0 && git push origin v1.0.0`).
4. Workflow automatically run karega:
   - `npm ci`
   - `npm run build`
   - `npm test`
   - `cargo fmt --all -- --check`
   - `cargo clippy --all-targets --all-features -- -D warnings`
   - `cargo test --all`
   - `npx tauri build --target x86_64-pc-windows-msvc --bundles nsis`
   - Outputs copy honge `release/windows/` mein + `SHA256SUMS.txt` generate hoga.
5. Job complete hone ke baad **Artifacts** se `jabaz-launcher-windows-x64` download karo:
   - `release/windows/JABAZ-Launcher-Setup-x64.exe`
   - `release/windows/JABAZ-Launcher-Portable-x64.exe`
   - `release/windows/SHA256SUMS.txt`

---

## Option B — Local Build on Windows 10/11 (x64)

### Prerequisites
1. **Microsoft Visual Studio C++ Build Tools** (`Desktop development with C++`) + Windows SDK.
2. **Rust** (`rustup target add x86_64-pc-windows-msvc`).
3. **Node.js 22+** aur **npm**.
4. **WebView2 Runtime** (Windows 11 / updated Windows 10 mein built-in).

### Commands
```powershell
npm ci
npm run build
npm test
cd src-tauri
cargo fmt --all -- --check
cargo clippy --all-targets --all-features -- -D warnings
cargo test --all
cd ..
npx tauri build --target x86_64-pc-windows-msvc --bundles nsis
```

### Actual Generated Outputs
- **NSIS Installer:** `src-tauri\target\x86_64-pc-windows-msvc\release\bundle\nsis\JABAZ Launcher_1.0.0_x64-setup.exe`
- **Portable Executable:** `src-tauri\target\x86_64-pc-windows-msvc\release\jabaz-launcher.exe`

*(Public distribution se pehle `signtool.exe` ya Tauri `windows.certificateThumbprint` se code-sign zaroor karein taaki Windows SmartScreen warning na aaye.)*

---

## Important Note About Linux Sandbox
Ye development environment **Ubuntu 24.04 Linux** hai. Yahan Linux binaries compile aur verify hui hain — **koi bhi Linux binary rename karke `.exe` nahi banayi gayi hai**. Genuine Windows `.exe` sirf Windows MSVC toolchain (`windows-latest` GitHub Actions ya local Windows PC) se banega.
