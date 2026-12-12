# Using the web app (PWA): what won't work

Back to the [user guide](index.md). Moved from the README.


Utopia in a browser, installed to the home screen or not, runs the same apps and keeps the same data. A browser can't reach some of the phone's features. Full table: [What works where](../guide/devices.md#what-works-where).

| Doesn't work on the web | Use instead |
| --- | --- |
| Anything while Utopia is closed: reminders, schedules, workflows and sync wait until you open it | The phone apps (Android about every 15 min, iPhone when the system allows) |
| Step counter, compass, health data (Apple Health, Health Connect) | The phone apps |
| Face ID or fingerprint, except through a passkey (opt-in) | The phone apps |
| NFC (only Chrome on Android), contacts (only where the browser allows) | The phone apps |
| Home-screen widgets: only the widgets inside Utopia | The phone apps |
| Drime: it lets browsers in only from its own site | The phone apps, or a folder, Google Drive, WebDAV |
| Folder sync in Safari and Firefox: picking a folder needs Chrome or Edge | Chrome or Edge, Google Drive, WebDAV, or "All your devices" |
| Sharing into Utopia from other apps in Safari | Install from Chrome or Edge, or the phone apps |
| Most MCP servers: they don't accept calls from a web page | Turn on **Send through my relay** (your relay then sees the calls), or the phone apps |
| Keeping your data if you never install it: Safari may clear a site's storage after weeks away | Install it (Add to Home Screen), or use any sync or backup |

It works the same on the web: apps, data, AI, Sign in with Google, your devices' sync, backups to Google Drive, OneDrive and Dropbox, QR scanning, printing and sharing out. Sign in with Google needs your Google web client to list the address you open Utopia at (see [Storage](../guide/storage.md#your-google-account)).
