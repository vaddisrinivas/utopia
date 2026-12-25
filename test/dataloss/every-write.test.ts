// The process dies before each storage write of every kind of change in turn: after a restart a person sees the old state or the new one, never half of each.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { disk, fresh, restart, torn } from "./env";

const { library } = await import("@utopia/device/device");
const { parsePackage } = await import("@utopia/runtime/package");
const { workspaces } = await import("@utopia/runtime/perms");
const { writeConfig, readConfig } = await import("@utopia/runtime/appsettingsConfig");
const { makeBackup, restoreBackup } = await import("@utopia/device/backup");
const { folders, newFolder } = await import("@utopia/device/home");

const app = (f: string) => parsePackage(JSON.parse(readFileSync(`apps/${f}.utopia.json`, "utf8")));
const rows = (t: string) => ({ habits: [{ id: "a", name: t }] });
const ws = (name: string) => ({ id: "fam", owner: "o", name, groups: { g: [name] }, people: {}, devices: {} });
const seed = () => { fresh(); library.install(app("habits")); library.save("habits", rows("old")); library.grant("habits"); workspaces.set(ws("old")); };
/** Everything a person would call their state. */
const state = () => JSON.stringify({ ids: library.ids(), apps: library.ids().map((i) => library.get(i)?.name), data: library.ids().map((i) => library.data(i)), grants: library.ids().map(library.granted), pinned: library.pinned(), ws: workspaces.all(), folders: folders(), theme: readConfig("theme.mode") });

const paths: [string, () => unknown][] = [
  ["an app's row", () => library.save("habits", rows("new"))],
  ["a setting", () => writeConfig("theme.mode", "dark")],
  ["a workspace and its member list", () => workspaces.set(ws("new"))],
  ["leaving a workspace", () => workspaces.drop("fam")],
  ["installing an app", () => library.install(app("bird-sightings"))],
  ["removing an app", () => library.remove("habits")],
  ["pinning", () => library.pin("habits")],
  ["a home folder", () => newFolder("Mine", "habits")],
  ["restoring a backup", () => { const b = makeBackup(); b.data.habits = rows("restored"); restoreBackup(b, "replace"); }],
];

describe.each<[string, () => unknown]>(paths)("%s", (_name, change) => {
  it("is whole or not at all wherever the process dies", () => {
    seed();
    const old = state(), from = disk.writes;
    change();
    const done = state(), writes = disk.writes - from, halves: string[] = [];
    for (let n = 1; n <= writes; n++) {
      seed();
      Object.assign(disk, { failAt: disk.writes + n, mode: "dead", log: [] });
      try { change(); } catch { /* the process is gone */ }
      const at = disk.log.at(-1);
      restart();
      const now = state();
      if (now !== old && now !== done) halves.push(`write ${n} of ${writes} (${at}): ${now}`);
      expect(torn()).toEqual([]);
    }
    expect(halves, `old ${old}\nnew ${done}`).toEqual([]);
  });
});
