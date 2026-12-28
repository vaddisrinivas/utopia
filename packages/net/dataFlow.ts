// What leaves the device, by feature (H083): one table, the source for the privacy page's data-flow section, checked against the code that sends it (test/dataFlow.test.ts).
export type Flow = { id: string; feature: string; leaves: string; to: string; off: string; code: string };
/** `code` is the module that makes the request; the test checks it exists and still makes a network call, so a new network path can't go undocumented here. */
export const DATA_FLOWS: Flow[] = [
  { id: "ai", feature: "AI assistant", leaves: "Your question and the context you sent with it", to: "The AI provider you chose, with your own key", off: "Settings → Assistant: remove the key", code: "packages/ai/ai.ts" },
  { id: "sync", feature: "Sync", leaves: "Encrypted changes (the relay never sees plain data)", to: "Your relay", off: "Settings → Sync: turn off", code: "packages/runtime/session/sync.ts" },
  { id: "folder", feature: "Folder and cloud storage", leaves: "Encrypted library files and backups", to: "The folder or cloud you picked", off: "Settings → Data: remove the folder", code: "packages/sync/folder.ts" },
  { id: "drive", feature: "Drive services", leaves: "Encrypted files", to: "Google Drive, Drime, WebDAV, OneDrive or Dropbox, as you chose", off: "Settings → Data: sign out", code: "packages/runtime/session/drive.ts" },
  { id: "connectors", feature: "Connectors and MCP servers", leaves: "What an allowed app asks them", to: "The server or account you connected", off: "Privacy dashboard: turn off an app's link", code: "packages/runtime/connector.ts" },
  { id: "tools", feature: "Tool packs", leaves: "The request for the pack file (no data of yours)", to: "The tools host", off: "Don't open the tool", code: "packages/runtime/toolload.ts" },
  { id: "live", feature: "Live play", leaves: "Sealed game moves and controller input while you host or join a live game", to: "The relay the host chose", off: "Leave the game; nothing is sent outside one", code: "packages/sync/live.ts" },
  { id: "shared", feature: "Shared spaces", leaves: "Encrypted shared changes", to: "The relay of the space", off: "Settings → Sharing: leave the space", code: "packages/runtime/session/shared.ts" },
  { id: "sources", feature: "App sources and installs", leaves: "The request for a list or app file (no data of yours)", to: "The source or link you added", off: "Settings → Sources: remove it", code: "packages/device/device.ts" },
  { id: "publish", feature: "Publishing", leaves: "The rows of a list you publish, not encrypted: anyone with the link can read them", to: "Your relay", off: "Settings → Your data → Publish a list: turn its formats off", code: "packages/sync/publish.ts" },
  { id: "crash", feature: "Crash reports", leaves: "A crash report you choose to send", to: "The address in the report sheet", off: "Settings → Diagnostics: don't send", code: "packages/device/crash.ts" },
];
