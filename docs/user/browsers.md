# Browser support matrix

Back to the [user guide](index.md). What fails where: [using the web app](web-app.md). In-app help says the same in one line per feature.

The app itself works offline once it has loaded. Each tool family needs one online first use, then works offline (see [ADR 0017](../decisions/0017-tools-on-demand-own-branch.md)).

| Feature | Chrome | Edge | Safari | Firefox | Fallback in the web app |
| --- | --- | --- | --- | --- | --- |
| Run apps, store data on the device | Yes | Yes | Yes | Yes | Storage falls back to localStorage where IndexedDB or WebCrypto is missing (some private modes) |
| Install to home screen (PWA) | Yes | Yes | Yes (Add to Home Screen) | No install; runs in the tab | Runs in the tab |
| Keep data after weeks away | Yes | Yes | Not guaranteed (Safari may clear storage) | Yes | Install it, or use sync or backup |
| Folder as storage (File System Access) | Yes | Yes | No | No | Use Google Drive, OneDrive, Dropbox, WebDAV |
| Scan QR and barcodes | Yes (native detector) | Yes (native detector) | Yes (library) | Yes (library) | Library scanner where no native detector |
| Passkeys for the app lock (opt-in) | Yes | Yes | Yes | Yes | Off by default ([ADR 0014](../decisions/0014-no-passkeys-by-default.md)) |
| Share into Utopia from other apps | Yes | Yes | No | No | Install from Chrome or Edge, or use the phone app |
| NFC | Chrome on Android only | No | No | No | Phone apps |
| Contacts, calendar, step counter, health | No | No | No | No | Phone apps |
| Sign in with Google (OAuth, PKCE) | Yes | Yes | Yes | Yes | Needs your own client id ([ADR 0013](../decisions/0013-no-baked-oauth-client-ids.md)) |
| MCP servers from a web page | Only through your relay | Only through your relay | Only through your relay | Only through your relay | Relay sees the calls in clear |

## Versions

Minimum versions for the browser-only features are not pinned here yet. The owner confirms the floor before we publish one; until then treat "Yes" as "current release". Feature checks in the app use feature detection, not version sniffing.

## Testing

Browser end to end tests run on Chromium only ([testing](../contributor/testing.md#browser-end-to-end)). Safari and Firefox are checked by hand before a release ([device matrix](../maintainer/devices.md)).
