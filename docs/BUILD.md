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

### macOS — experimental

Build on a Mac with Xcode Command Line Tools and the system utilities `sips`, `iconutil`, `lipo`, `codesign` and `hdiutil`. The installer build needs both arm64 and x64 Electron distributions. It converts `assets/icon.png` to an ICNS icon, uses `@electron/packager`'s universal target and checks that the main executable contains both Apple silicon and Intel slices.

- Output: `release/Multi-Resolution-Planning.dmg`. The image shows the app and the **Applications** shortcut. The bundled Electron runtime requires macOS 13 or later.
- The app is ad-hoc signed, **not** Developer ID signed or notarized. A valid internal signature does not mean Gatekeeper will accept a browser download. See [first launch on Mac](../README.md#mac-experimental).
- To update, export a backup, quit with **⌘Q** and replace the app in **Applications**. Removing the app leaves `~/Library/Application Support/MultiResolutionPlanning` intact.

#### Checking a Mac candidate on GitHub

In a public repository, choose **Actions → Mac disk image → Run workflow** on the revision to test. The [manual workflow](../.github/workflows/mac-dmg.yml) uses standard Apple silicon and Intel runners. It cannot publish a release.

- **Default:** Each Mac builds and tests its own universal image. Neither file is kept.
- **Candidate:** Check available free artifact storage before selecting this option. It saves one DMG and its SHA-256 file as a public workflow artifact for one day. Both Macs verify the same DMG against the build job’s checksum before testing it. The artifact exists **before** the tests finish; check both jobs before using it.

The tests mount the image read-only, copy the app into a temporary Applications folder, eject the image, check the binaries and licenses, then run the planner with disposable profiles. Gatekeeper rejection is reported separately. A successful run does not verify Finder’s first-open experience. Test the actual download through a browser on a clean Mac account without changing security settings.

## Check the distribution

The application ID is `org.multiresolutionplanning.planner`. The ASAR contains only a minimal manifest, the offline page, its icon and the Electron runtime scripts. The project's `LICENSE` and generated `THIRD_PARTY_NOTICES.txt` are readable outside the ASAR in `resources/` on Windows or `Contents/Resources/` inside the Mac app. Electron's `LICENSE` and `LICENSES.chromium.html` remain alongside the executable on Windows. On the Mac disk image, the notices travel inside the app in `Contents/Resources/` as `LICENSE.electron.txt` and `LICENSES.chromium.html`.

Before distribution, use a disposable OS account or VM to test a clean install, launch, update and uninstall with a sample plan. Check that the plan survives replacement and reinstallation and that unrelated files are not removed. A successful build alone does not verify these steps.
