# H055: Windows and Linux desktop

**Status: draft, owner decides.** Draft ADR, to become `docs/decisions/00NN-...` once the owner picks an option.

## Context

Utopia runs on iPhone, Android, the Mac (a Swift WKWebView shell, [ADR 0007](../../decisions/0007-swift-mac-shell.md)) and the web. Windows and Linux have no native app. Windows is in CI only as a browser. The web app is installable as a PWA on Windows and Linux desktops (Chrome and Edge), and [ADR 0006](../../decisions/0006-expo-single-codebase.md) already says Windows and Linux "work too" through it.

## Options

1. **Non-goal (keep the PWA).** Windows and Linux use the installed web app. No new shell. Cost: no native file dialogs, no tray, no OS notifications beyond the browser's, folder sync needs Chrome or Edge.
2. **Electron.** A second large runtime. [ADR 0007](../../decisions/0007-swift-mac-shell.md) rejected it for the Mac. Same reasoning applies.
3. **Tauri.** Smaller than Electron; needs a Rust toolchain and its own per-OS op layer, so the one op registry ([ADR 0007](../../decisions/0007-swift-mac-shell.md)) gets a second implementation.
4. **Windows-only WebView2 shell** later, same pattern as the Mac shell, if demand shows.

## Recommendation (for the owner, not decided)

Option 1 now, and revisit option 4 when there is a real user need. It keeps one op registry and avoids a second maintained runtime.

## Consequences if option 1

- README and [web app](../../user/web-app.md) say plainly that Windows and Linux use the installed web app.
- Add a non-goal line to [P001](P001-lts-scope.md).

## Decision

_Owner to write here: option, date, and who will be told._
