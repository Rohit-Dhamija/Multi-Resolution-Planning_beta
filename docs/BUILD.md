# Build the desktop app locally

Use Node.js 22.18 or newer and npm on the target operating system. Run these commands from the repository root. Dependency installation and Electron packaging may need internet access to populate local caches. The installed planner does not need Node.js or npm.

```sh
npm ci
npm run package
```

`npm run package` type-checks, builds the renderer and creates an unpacked desktop app in `release/Multi-Resolution Planning-<platform>-<arch>/` for the host architecture. Keep the whole directory together on Windows.

## Build an installer

```sh
npm run installer
```

This runs the same checks and builds a fresh package in a temporary directory. It does **not** require or reuse the unpacked output. Move a previous output with the same name aside before rebuilding. Neither command installs, launches or publishes the app.

### Windows x64

Use Windows with NSIS 3. Put the directory containing `makensis.exe` on `PATH` and check `makensis /VERSION` in PowerShell or Command Prompt. NSIS is only needed to build the installer.

- Output: `release/Multi-Resolution-Planning-Setup-x64.exe` (unsigned; Windows may warn about the publisher).
- Setup installs for the current user in `%LOCALAPPDATA%\Programs\MultiResolutionPlanning`. If an unregistered folder already exists, setup can offer `MultiResolutionPlanning-Desktop` instead. A shortcut with a different target or arguments is preserved; the new Start menu entry gets a distinct name. An interactive first installation opens the app. Silent installs, repairs and updates do not.
- To update, export a backup, quit the planner and run the new installer. Setup stages the payload before replacing registered files. It does not run the previous uninstaller. If replacement fails, it attempts to restore the old files. Uninstall through **Installed apps**. The profile in `%LOCALAPPDATA%\MultiResolutionPlanning` stays separate.
- **Help → Windows startup & pinning** explains how to pin the running app. Opening at sign-in is optional, per Windows user, and not included in backups. The setting is unavailable in development, portable and test runs.
- Run `node tests/installer.mjs` on Windows with NSIS on `PATH` for an isolated smoke test. It uses a small stand-in executable, a temporary menu directory and an INI file instead of the registry. This does not replace testing the final installer on a clean Windows account.

### macOS — unverified

Build on a Mac with Xcode Command Line Tools and the system utilities `sips`, `iconutil`, `lipo`, `codesign` and `hdiutil`. The installer build needs both arm64 and x64 Electron distributions. It converts `assets/icon.png` to an ICNS icon, uses `@electron/packager`'s universal target and checks that the main executable contains both Apple silicon and Intel slices.

- Output: `release/Multi-Resolution-Planning.dmg`. The app is ad-hoc signed, **not** Developer ID signed or notarized. Gatekeeper may block it. The build and installation still need testing on both architectures.
- Open the disk image and drag **Multi-Resolution Planning** to **Applications**. To update, export a backup, quit and replace the app. Removing the app leaves `~/Library/Application Support/MultiResolutionPlanning` intact.

## Check the distribution

The application ID is `org.multiresolutionplanning.planner`. The ASAR contains only a minimal manifest, the offline page, its icon and the Electron runtime scripts. The project's `LICENSE` and generated `THIRD_PARTY_NOTICES.txt` are readable outside the ASAR in `resources/` on Windows or `Contents/Resources/` inside the Mac app. Electron's `LICENSE` and `LICENSES.chromium.html` remain alongside the executable or app bundle. The Mac app also carries copies in `Contents/Resources/` as `LICENSE.electron.txt` and `LICENSES.chromium.html`.

Before distribution, use a disposable OS account or VM to test a clean install, launch, update and uninstall with a sample plan. Check that the plan survives replacement and reinstallation and that unrelated files are not removed. A successful build alone does not verify these steps.
