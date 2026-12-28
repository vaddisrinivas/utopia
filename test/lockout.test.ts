// @vitest-environment jsdom
// Row 431: a locked copy this device has no key for never goes over entries that are readable here.
import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { forgetLock, holdBack, isHeldBack, newLock, noKeyHere, resting, sealWith } from "@utopia/sync/applock";
import { setSecret } from "@utopia/net/secrets";
import { library } from "@utopia/device/device";
import { comesShutText, restoreBackup, shutIn, type Backup } from "@utopia/device/backup";
import { parsePackage } from "@utopia/runtime/package";

vi.mock("@utopia/sync/desktop", async (orig) => ({ ...(await orig<object>()), desktop: async () => ({ has: (op: string) => op === "unlock", call: async () => true }) })); // the Mac app's check says yes

const habits = parsePackage(JSON.parse(readFileSync("apps/habits.utopia.json", "utf8")));
const locked = (): Backup => ({ utopia: "backup", v: 1, at: 1, order: ["habits"], apps: { habits }, data: { habits: { $sealed: "x", $k: "ab" } }, grants: {}, pinned: [], folders: [], locks: { habits: {} } }) as never;

it.each(["merge", "replace"] as const)("%s of a locked copy without its key: what was typed here stays readable", (how) => {
  localStorage.clear();
  library.install(habits, "");
  library.save("habits", { habits: [{ id: "mine", name: "Typed here before restore" }] } as never);
  restoreBackup(locked(), how);
  expect(JSON.stringify(library.data("habits"))).toContain("Typed here before restore");
  expect(localStorage.getItem("utopia:locks") ?? "").not.toContain("habits");
});

it("held, typed in, then the lock is off elsewhere: what was typed is not counted as sent", () => {
  localStorage.clear();
  library.install(habits, "");
  library.save("habits", { habits: [{ id: "mine", name: "Typed here before restore" }] } as never);
  const base = library.snapshot();
  localStorage.setItem("utopia:syncBase", JSON.stringify(base));
  library.apply({ ...base, data: { habits: { $sealed: "x", $k: "ab" } }, locks: { habits: {} } } as never, false, true);
  library.save("habits", { habits: [{ id: "new", name: "typed since" }] } as never);
  const sent = library.apply({ ...base, data: { habits: { habits: [] } }, locks: {} } as never, false, true);
  expect(JSON.stringify(sent.data)).not.toContain("typed since"); // the base stays the old one
  expect(JSON.stringify(library.snapshot().data)).toContain("typed since"); // and it goes out with the next round
  expect(isHeldBack("habits")).toBe(false);
});

it("held and typed in: a local write lets nothing through, a round with a free way says to send first", () => {
  localStorage.clear();
  library.install(habits, "");
  library.save("habits", { habits: [{ id: "mine", name: "here" }] } as never);
  expect(holdBack("habits", { $sealed: "x", $k: "ab" }, { habits: {} }, true)).toBe("keep");
  library.save("habits", { habits: [{ id: "new", name: "typed since" }] } as never);
  expect(holdBack("habits", { habits: [] }, undefined, false)).toBe("keep");
  expect(holdBack("habits", { habits: [] }, undefined, true)).toBe("send");
  expect(resting("habits", "Habits")?.message).toBe("Habits isn't syncing here"); // its share too (424)
});

it("versions that wait for an unlock are no question while the lock's key isn't here", () => {
  localStorage.clear();
  library.install(habits, "");
  library.save("habits", { habits: [{ id: "mine", name: "Typed here" }] } as never);
  expect(holdBack("habits", { $sealed: "x", $k: "ab" }, { habits: {} }, true)).toBe("keep");
  const at = Date.now(), two = { app: "habits", path: "habits", row: '["data"]', cell: "habits", at, by: "a", keepAt: at + 1, keepBy: "b", keep: { $sealed: "x", $k: "ab" } };
  library.keepBoth([{ ...two, other: { $sealed: "y", $k: "ab" } }, { ...two, at: at - 1, other: { $clear: 1, rows: [['["data","habits","habits",["mine"]]', { name: '"Secret"' }]], t: {}, seen: {} } }] as never);
  expect(library.allConflicts().filter((c) => c.app === "habits" && !c.done)).toHaveLength(2); // kept
  expect(library.conflicts().filter((c) => c.app === "habits")).toEqual([]);
});

it("the apps a backup can't give back are those locked with no key wrapped by a sync code", async () => {
  localStorage.clear(); setSecret("sync", JSON.stringify({ relay: "", code: "abcd-efgh-ijkl" }));
  const data = sealWith("habits", await newLock("habits"), { habits: [] }), real = JSON.parse(localStorage.getItem("utopia:locks")!) as { habits: object };
  const b = (locks: object) => ({ apps: { habits }, data: { habits: data }, locks }) as never;
  expect(shutIn(b({ habits: {} }))).toEqual(["habits"]);
  expect(shutIn(b({ habits: real.habits }))).toEqual([]);
  expect(shutIn(b({ habits: { s: "1", w: "2" } }))).toEqual(["habits"]); // a wrap that opens nothing
  setSecret("sync", JSON.stringify({ relay: "", code: "mnop-qrst-uvwx" })); expect(shutIn(b(real))).toEqual(["habits"]); // made with another code
  forgetLock("habits"); setSecret("sync", "");
});

it("before a restore onto a phone without the app, the ones that will stay shut are named", () => {
  localStorage.clear();
  expect(comesShutText(locked())).toContain((habits.name ?? "habits") as string);
  library.install(habits, "");
  library.save("habits", { habits: [{ id: "mine", name: "here" }] } as never);
  expect(comesShutText(locked())).toBe(""); // readable here: it stays, said elsewhere
});

it("an app already behind a lock with no key here is known as that", () => {
  localStorage.clear();
  library.install(habits, "");
  expect(noKeyHere("habits")).toBe(false);
  localStorage.setItem("utopia:locks", JSON.stringify({ habits: {} }));
  expect(noKeyHere("habits")).toBe(true);
});
