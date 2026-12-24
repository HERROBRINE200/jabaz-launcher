# Windows 10/11 Build Instructions (Installer & Portable)

JABAZ Launcher targets Windows 10 and Windows 11 (64-bit) using Tauri 2 + WebView2.

---

## Build on Windows 10/11 (Recommended)

### Prerequisites
1. **Microsoft C++ Build Tools** (Desktop development with C++ workload).
2. **Rust** (`rustup` targeting `x86_64-pc-windows-msvc`).
3. **Node.js 20+** and **npm**.
4. **WebView2 Runtime** (pre-installed on Windows 11 and modern Windows 10).

### Steps
```powershell
git clone <your-repo-url> jabaz-launcher
cd jabaz-launcher
npm install
npm run build
npx tauri build --target x86_64-pc-windows-msvc
```

### Build Outputs
After compilation finishes:
- **Windows NSIS Installer**:
  `src-tauri/target/x86_64-pc-windows-msvc/release/bundle/nsis/JABAZ Launcher_1.0.0_x64-setup.exe`
- **Windows MSI Installer**:
  `src-tauri/target/x86_64-pc-windows-msvc/release/bundle/msi/JABAZ Launcher_1.0.0_x64_en-US.msi`
- **Portable Executable**:
  `src-tauri/target/x86_64-pc-windows-msvc/release/jabaz-launcher.exe`

*(Note: For distribution to end users without a SmartScreen warning, sign the installer and executable with a Windows code-signing certificate using `signtool.exe` or Tauri's `windows.certificateThumbprint` config.)*

---

## Linux Build Outputs (Current Build Environment)

In this Linux container, you can produce native Linux artifacts (`.deb`, `.AppImage`, and standalone binary):
```bash
npm run build
npx tauri build --bundles deb
```

*Cross-compiling Windows WebView2/NSIS executables directly from Linux without a Windows SDK/MSVC toolchain is not fully supported by Tauri's `tauri-plugin-*` native crates (`windows-native` keyring); use a Windows runner or GitHub Actions `windows-latest` job (see below).*

---

## Sample GitHub Actions CI Workflow for Windows Builds

```yaml
name: Build Windows Installer
on:
  workflow_dispatch:
jobs:
  build-windows:
    runs-on: windows-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
      - uses: dtolnay/rust-toolchain@stable
      - run: npm ci
      - run: npm run build
      - run: npx tauri build --bundles nsis
      - uses: actions/upload-artifact@v4
        with:
          name: jabaz-launcher-windows
          path: |
            src-tauri/target/release/bundle/nsis/*.exe
            src-tauri/target/release/jabaz-launcher.exe
```
