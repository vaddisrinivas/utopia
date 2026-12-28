# ADR 0054: Tauri 2 for the Windows and Linux app; the Mac stays on its Swift shell

- Status: Accepted
- Date: 2026-12-14

## Context

Windows and Linux have had no app: the web build installed as a PWA. The [first-class matrix](../reference/first-class.md) counted that as 0 native cells on both columns, against the 58 the Mac app has through `desktop/mac`. The owner rule (UTOPIA.md item 8) is the platform's own API wherever one exists. So: what is the one shell for the two desktops, built once, that keeps the web export as the renderer (the Mac wrapper does the same) and answers the Mac's ops so the page keeps one adapter (`packages/sync/desktop.ts`)?

## Decision

Tauri 2 in `desktop/tauri` (Rust, MIT or Apache-2.0), wrapping `dist/` from `expo export -p web`. It answers the same `ping` and ops as `desktop/mac/bridge.swift` through `window.utopiaDesktop.call(op, args)` (the Mac's is `window.utopiaMac`); the page code is `onDesktop` and has no per-OS branch. The Mac app is not migrated: it stays on the Swift shell. Updater: not built in (see Consequences).

Built, and what each op uses: notification, clipboard-manager, os, autostart (the `loginItem` op), single-instance, deep-link (`utopia:`; `web+utopia` is a browser-only scheme and stays in the web manifest), window-state, global-shortcut (Ctrl+Alt+U), opener, plus `serialport` (serial), `btleplug` (Bluetooth LE: WinRT and BlueZ), `tts` (speech), `keepawake` (screen on), and the kernel's power files or `GetSystemPowerStatus` (battery). Native menu with keyboard shortcuts and a tray with the shell's places (Create, Find, Inbox, Scan), as `desktop/mac/main.swift` has. `.utopia.json` and `.utopia.yaml` open the open screen, as on the Mac. Reminders are held by the shell while it runs (the tray keeps it running with the window closed); the dialog and fs plugins are registered for the next ops but no op uses them yet.

## Why

Measured on the maintainer's Mac, 2026-12-14, Tauri 2.13, Rust 1.100:

| | Tauri (built) | Electron | react-native-windows |
| --- | --- | --- | --- |
| Web view | the OS's: WebView2 (Chromium) on Windows, WebKitGTK on Linux | its own Chromium, same everywhere | none: native WinUI widgets |
| Release binary | 16.3 MB macOS arm64 release binary (17,073,536 bytes; the 38 MB web export embedded and compressed); Windows and Linux installers not built here | typically 80 to 150 MB installers (not measured here) | small, but Windows only |
| Reuses the web export | yes, unchanged | yes | no: the renderer would be rewritten per component |
| Linux | yes | yes | no (Windows only) |
| Bridge to the OS | Rust, one `ops/` file per group | Node, one more JS door | C++/C# native modules |
| Idle memory | one web view process per window; lower than Chromium-per-app in general, not measured here | a full Chromium per app, 150 MB and up in general, not measured here | lowest of the three, in general |

- **One renderer, the web build.** Electron and Tauri both keep it; react-native-windows does not, and has no Linux, so it fails the "one shell for both" test before size matters. It stays listed as `rn-desktop` in the matrix for renderer-level work.
- **Size and memory.** Tauri does not ship a browser; Electron ships one per app. The installer difference is the largest of the three trade-offs and the only one a user sees before opening the app. Memory is the same story, but the figure above is from general experience, not from a run here.
- **What it costs: the web view is not ours.** Electron gives the same Chromium on every machine. Tauri gives whatever is installed: WebView2 is evergreen and on Windows 11 already (Windows 10 gets a bootstrapper), but **WebKitGTK is the weak side**: it trails Chromium, has no Web Bluetooth, Web Serial, File System Access or WebXR, and its camera, microphone and GPU paths vary by distribution and driver. The page already feature-detects and the shell answers Bluetooth and serial itself, but the camera and microphone prompts on WebKitGTK, service worker use there, and Wayland behaviour are **unverified: nothing in this lane ran on Linux**.
- **Same web view as the Mac.** On macOS Tauri uses WKWebView, as `desktop/mac` does. It compiled and ran here against the real export (`review/desktop/tauri-home.png`), which is the proof that the page needs no change, not a reason to move the Mac.

## What each OS loses (still web or missing after this)

- **Windows:** Hello unlock and Credential Locker secrets, geolocation, share target, contacts and calendar pickers, OCR, badge (a taskbar overlay icon, not drawn yet), Jump Lists. Notifications from an unpackaged build show the build's own name until installed.
- **Linux:** fingerprint unlock (fprintd), secrets (libsecret), location (GeoClue), the share portal and file portal ops, contacts and calendar (Evolution). Global shortcuts do not work on Wayland (the plugin's limit); a tray icon needs AppIndicator support, which stock GNOME lacks without an extension. Packaging is deb, rpm and AppImage; Flatpak is not built.
- **Both:** reminders fire only while the app runs (autostart and the tray cover a restart); iOS-style scheduling by the OS is not offered. `unlock` is missing, so one-app lock on these two uses a passkey (off by default) or none.

## Alternatives considered

- **Electron.** Same renderer on every OS and the best web-view consistency, which would remove the WebKitGTK risk. Rejected for size and memory, a second runtime (Node) beside Rust-free JS, and a larger update surface; revisit only if WebKitGTK proves unusable for the camera or XR rows, since the ops and the page adapter would carry over unchanged.
- **react-native-windows.** Native widgets, but Windows only and a rewrite of the renderer for each component; not one shell.
- **The PWA only (status quo).** Zero code, zero native cells; the matrix gap is the reason this ADR exists.
- **Tauri on the Mac too.** Same WKWebView, but the Swift shell already holds EventKit, Vision, Contacts, Keychain, Spotlight and the print panel as system frameworks; Tauri would need Rust bindings for each, and gives nothing the Mac lacks. No: not migrated here.

## Consequences

- Two bridges to keep in step. The matrix generator reads `NATIVE` and `OPS` in `desktop/tauri/src/ops/*.rs` as it reads `desktop/mac/ops`, so a cell turns native only when the op exists, and `test/first-class.test.ts` stops a regression.
- CI: `.github/workflows/desktop.yml` (manual, SHA-pinned actions) builds NSIS and MSI on Windows and deb, rpm and AppImage on Ubuntu, with `cargo test` and clippy first. Windows needs `llvm-rc` or the MSVC resource compiler (the runner has it); a Mac host can type-check the Windows target only with a stand-in for it. Linux needs the web view, D-Bus, udev and speech-dispatcher development packages (listed in the workflow), so it cannot be checked from this Mac.
- Rust 1.94 or newer (Tauri 2.13): the older toolchain in `/usr/local` fails.
- `keepawake` is a Windows and Linux dependency only (its Apple bindings do not build on the current toolchain), so the Mac build of this crate answers `awake` with an error; the Mac has its own.
- **Updater: off.** The updater plugin is not included, because it needs a signing key the owner has not created and a release gate that signs installers; a release is built by `release.yml` from a mirrored commit and installed by hand, as the Mac DMG is. Turning it on is a plugin, a public key in `tauri.conf.json` and a signed manifest, as a later ADR. The app carries its tool pack and app catalog, since the page's policy runs only the app's own scripts, so a corrected tool comes only with a newer version, installed by hand. A withdrawn tool or app is switched off sooner: when online, the app also reads the site's signed list and keeps the last one it saw (`withdrawn` in `packages/runtime/toolload.ts`). A copy that is never online keeps what it was installed with.
- **Licences.** The installers carry `/LICENSE` and the notices of the Rust libraries, made by cargo-about in the workflow; `desktop/tauri/about.toml` lists the licences allowed, and any other, or none, stops the build.
- **Signing: none.** Windows shows SmartScreen for an unsigned installer; Linux packages are unsigned. Authenticode is an owner decision (cost, a certificate).
- The `.utopia.json` file association claims the `json` extension (Windows and Linux type by extension, as macOS does); the open screen asks before installing, so an unrelated JSON file does nothing harmful, but the app appears in "Open with" for every JSON file.
