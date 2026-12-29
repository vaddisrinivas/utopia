// Work data stays in its workspace: on a device somebody else manages, a workspace's apps never go to the person's own places (their other devices, folder, cloud, backups, watch).
// Every file that goes through all the apps and also has a way off the device is listed here with why that is right. A new one is red until somebody has looked.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

const ALL = /library\.(ids|all|snapshot|trash|conflicts|allConflicts|inbox)\(|\binstalled\(\)|\bnamed(Own)?\((true|false)?\)|voiceIndex\(|widgetSnapshot\(|glance\(|makeBackup\(|library\.nearWire/;
const OUT = /netFetch|httpMail|putBlobs|putFiles|Clipboard|copyText\(|Sharing\.|navigator\.share|desktop\(\)|replaceOSIndex|setGlance|setIndex|syncCrdt|syncFolder|backupText|createWidget|updateSnapshot|requireOptionalNativeModule/;
/** `own`: it leaves a managed workspace's apps out, through one of LEFT_OUT. Anything else says why their data may go through it. */
const PLACES: Record<string, string> = {
  "packages/ai/agent.ts": "the assistant: goes by the workspace's own AI rule (shutToAi)",
  "packages/device/backup.ts": "own",
  "packages/device/backups.ts": "own",
  "packages/device/device.ts": "own",
  "packages/device/mediaStore.ts": "own",
  "packages/device/sharing.ts": "an app file or a link to it, never data; only looks which apps are here",
  "packages/device/startOver.ts": "own",
  "packages/device/watchPost.ts": "own",
  "packages/native/erase.ts": "takes away, sends nothing",
  "packages/native/follow.ts": "reminders of this device alone",
  "packages/native/phoneSearch.ts": "this device's own search, per app and switched on by hand; emptied with the app",
  "packages/native/widget.android.tsx": "this device's own home screen",
  "packages/native/widget.ios.tsx": "this device's own home screen",
  "packages/runner/flows.ts": "a rule the person made themselves, for an app they allowed it for; none runs on a managed workspace's app (workOf)",
  "packages/sync/nearbyHere.ts": "own",
  "src/shell/demo.ts": "fetches demo sounds",
  "src/shell/sys/connections.ts": "names of apps beside their accounts, on screen",
  "src/shell/sys/diagnostics.ts": "app ids and versions, by a tap",
  "src/shell/sys/discover.ts": "fetches catalogs; looks which apps are here",
  "src/shell/sys/library.ts": "a link to an app, by a tap",
  "src/shell/sys/privacy.ts": "lists of names and counts, by a tap",
  "src/shell/sys/publish.ts": "one list, by the person's tap; of a managed workspace's app only where it allows public pages (mayPublish)",
  "src/shell/sys/storage.ts": "own",
  "src/shell/sys/sync.ts": "counts and states, by a tap",
  "src/shell/voice.ts": "own",
};
const LEFT_OUT = /\b(ownOnly|withoutManaged|namedOwn|managedApps|nearWire|makeBackup|backupText|syncFolder|glance)\b/;

const files = (dir: string): string[] => readdirSync(dir).flatMap((n) => { const p = join(dir, n); return n === "node_modules" || n === "ios" || n === "android" ? [] : statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(n) && !/\.(gen|test)\.tsx?$|\.d\.ts$/.test(n) ? [p] : []; });
const text = (p: string) => readFileSync(p, "utf8"), found = [...files("packages"), ...files("src")].filter((p) => !p.startsWith("packages/tools/")).filter((p) => { const t = text(p); return ALL.test(t) && OUT.test(t); });

it("every place that takes all apps and can send is listed, and no other", () => expect(found.sort()).toEqual(Object.keys(PLACES).sort()));
it("those for the person's own places leave a managed workspace's apps out", () => expect(Object.keys(PLACES).filter((p) => PLACES[p] === "own" && !LEFT_OUT.test(text(p)))).toEqual([]));
