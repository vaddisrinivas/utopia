// One gate for what leaves an app's own screen (ADR 0188): a file that reads app data and has a way to show or send it elsewhere asks it (runtime/shut.ts). A new one that doesn't is red here
// until it does, or somebody has looked and written down why its way out carries no app data the person didn't choose to send.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

const READS = /library\.(data|history|inbox|snapshot|trash)\(|\b(dataOf|buildIndex|indexApp|rowsOf|lists|dataFor|voiceIndex|glance|widgetSnapshot|widgetsSnapshot|linked)\(/;
const OUT = /scheduleNotificationAsync|\bremind\(|\bnative\(|sendFile\(|giveFile\(|Clipboard|copyText\(|Sharing\.|Share\.share|navigator\.share|linkFor\(|desktop\(\)|replaceOSIndex|setGlance|setIndex|updateSnapshot|createWidget|setActiveForLockScreen|createEvent|insertEvent|printAsync|\bfetch\(|netFetch|httpMail|makeMcpServer|asData\(|serveMcp|requireOptionalNativeModule/;
const GATE = /\b(mayShow|showData|shownFor|shutToAi|outside)\(/;
/** Those that don't ask, each with why that is right. */
const ALLOWED: Record<string, string> = {
  "packages/device/backup.ts": "the person's own backup: a locked app goes in sealed, a managed one not at all (own-places.test.ts)",
  "packages/device/device.ts": "the store itself, and the person's own sync: sealed, and without managed apps (own-places.test.ts)",
  "packages/device/sharing.ts": "sends an app's file or a link to it, never its data",
  "packages/device/watchPost.ts": "the watch runs the app itself, so it gets its data: not of a locked app (isLocked), nor of a managed one (ownOnly)",
  "packages/native/widget.android.tsx": "draws what home.ts and widgetNodes.ts made for outside",
  "packages/native/widget.ios.tsx": "draws what home.ts and widgetNodes.ts made for outside",
  "packages/runner/headless.ts": "runs an app's own action: what that asks of the phone is the app's own doing",
  "packages/runtime/runtime.ts": "the running app itself; what it reads of others comes gated from sync/channel.ts",
  "packages/runtime/session/shared.ts": "a session the person shares with others: its own rows",
  "src/games/store.ts": "a game's own saves and scores",
  "src/shell/commands.ts": "reads only when a kept copy was made; the link is to the app, without data",
  "src/shell/demo.ts": "sample rows, put in and taken out; fetches their sounds",
  "src/shell/sys/agents.ts": "copies an agent's address, no rows",
  "src/shell/sys/backup.ts": "a text set aside goes out only when the person asks, and not while its app is locked (device/aside.ts unlocked)",
  "src/shell/sys/connections.ts": "whether an account is connected, no rows; copies the webhook's signing token when the person asks",
  "src/shell/sys/discover.ts": "looks which copies of an app were here; fetches catalogs",
  "src/shell/sys/notion.ts": "looks only whether to say that locked entries are left out; what goes comes gated from import/notionBridge.ts",
  "src/shell/sys/publish.ts": "names the lists on screen and copies their link; what is published goes through sync/publish.ts",
  "src/shell/useApp.ts": "the app's own screen",
};

const files = (dir: string): string[] => readdirSync(dir).flatMap((n) => { const p = join(dir, n); return ["node_modules", "ios", "android", "tools"].includes(n) ? [] : statSync(p).isDirectory() ? files(p) : /\.(tsx?|mts)$/.test(n) && !/\.(gen|test)\.|\.d\.ts$/.test(n) ? [p] : []; });
const code = (p: string) => readFileSync(p, "utf8").replace(/^\s*(\/\/|\*|\/\*).*$/gm, "");
const places = [...files("packages"), ...files("src"), "scripts/mcp.mts"].filter((p) => { const t = code(p); return READS.test(t) && OUT.test(t); });

it("every file that reads app data and can show or send it elsewhere asks the gate, or says why not", () => {
  expect(places.length).toBeGreaterThan(20); // the search still finds them
  expect(places.filter((p) => !GATE.test(code(p))).sort()).toEqual(Object.keys(ALLOWED).sort());
});
it("whatever is made to be sent, the person's own rows without samples (`real`), is what may be sent", () => {
  const made = [...files("packages"), ...files("src")].filter((p) => p !== "packages/sync/channel.ts" /* asks where it hands a list out */).flatMap((p) => code(p).split("\n").filter((l) => /\breal\([^)]*library\.data\(/.test(l)).map((l) => [p, /\bshowData\(/.test(l)] as const));
  expect(made.length).toBeGreaterThan(2); expect(made.filter(([, asks]) => !asks)).toEqual([]);
});
it("the rule for AI is asked by itself only where a call is refused with its reason", () => {
  expect([...files("packages"), ...files("src")].filter((p) => /\baiClosed\(/.test(code(p))).sort()).toEqual(["packages/ai/ai.ts", "packages/sync/conflicts.ts"]);
});
it("a file that only reads an app's data, with no way out in it, is one somebody looked at: what it hands on stays on this device's own screens", () => {
  const read = [...files("packages"), ...files("src")].filter((p) => { const t = code(p); return /library\.data\(/.test(t) && !OUT.test(t) && !GATE.test(t) && !/\b(openRows|keepLocked|hasLocked)\(/.test(t); });
  expect(read.sort()).toEqual([
    "packages/ai/aiedit.ts", "packages/runtime/startersKept.ts", // the data's version number
    "packages/device/forms.ts", "packages/device/quietRound.ts", "packages/device/rowUndo.ts", "packages/device/undo.ts", "packages/device/backupProve.ts", "packages/runtime/safety.ts", // what changed here, compared or undone
    "packages/device/modes.ts", "packages/device/workspaceShare.ts", "src/shell/sys/flows.ts", "packages/native/agentsNative.ts", // Utopia's own rules and lists
    "packages/device/restore.ts", "packages/device/saveAnswer.ts", "packages/native/ownFiles.ts", "packages/runtime/appsettings.ts", // the app's own data, back into the app
    "src/shell/sys/appframe.ts", "src/shell/sys/collection.ts", "src/shell/sys/conflicts.ts", "src/shell/sys/open.ts", "src/shell/sys/requests.ts", // Utopia's own screens
  ].sort());
});
