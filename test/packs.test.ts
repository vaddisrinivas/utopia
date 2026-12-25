// Packs (packages/native/pack.ts, src/shell/sys/discover.ts, scripts/packs.mts): the file format, packs.json at publish, and Get pack.
import { catalogV2 } from "../scripts/lib/catalog";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { parsePackage, type UtopiaPackage } from "@utopia/runtime/package";
import { catalogPacks, parsePack, type Pack } from "@utopia/native/pack";
// @ts-expect-error tsx-only script path
import { writePacks } from "../scripts/packs.mts";

vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), Platform: { OS: "web" }, Alert: {}, AppState: {}, Linking: {}, Share: {} }));
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));
// Discover's module (src/shell/sys/discover.ts) brings the screen's own imports along: they aren't what these tests use
vi.doMock("expo-router", () => ({ router: { push: vi.fn() } }));
vi.doMock("@utopia/core/ui", () => ({ toast: vi.fn() }));
vi.doMock("../src/shell/incoming", () => ({ take: vi.fn() }));
vi.doMock("../src/shell/sys/kit", () => ({ seeded: (a: unknown) => a, apps: () => [], tile: () => ({}) }));
const store = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, String(v)), removeItem: (k: string) => void store.delete(k), clear: () => store.clear() } });
const { library } = await import("@utopia/device/device");
const { folders, newFolder } = await import("@utopia/device/home");
const { getPack, packs, told } = await import("@utopia/native/discover");

const catalog = new Map(catalogV2().map((p) => [p.utopia.id, p]));
const load = (id: string): UtopiaPackage => parsePackage(structuredClone(catalog.get(id)!));
const file = JSON.parse(readFileSync("packs/meetings.pack.json", "utf8"));
const meetings = parsePack(file, "meetings").pack;
const APPS = ["meeting-agenda-notes", "meeting-action-items", "decision-log", "workflows"];
const listings = () => APPS.map((id) => structuredClone(catalog.get(id)!)); // full files, as a phone's catalog has them: Get installs them as they are
const rules = () => (library.data("workflows")?.flows ?? []) as { id: string; enabled?: boolean }[];

beforeEach(() => store.clear());

describe("the pack file", () => {
  it("reads the example pack", () => {
    const { pack, warnings } = parsePack(file, "meetings");
    expect(warnings).toEqual([]);
    expect(pack).toMatchObject({ id: "meetings", name: "Meetings", folder: "Meetings", apps: APPS.slice(0, 3) });
    expect(pack.rules.map((r) => r.id)).toEqual(["share-decisions", "new-actions"]);
    expect(pack.rules.every((r) => r.enabled === undefined)).toBe(true);
  });

  it("says in plain words why a pack can't be used, all at once", () => {
    expect(() => parsePack([])).toThrow("A pack must be a JSON object");
    let msg = "";
    try {
      parsePack({ name: "", apps: ["Bad Id", 3], folder: "x".repeat(41), rules: [{ on: "nolist", then: "email" }, "x"] }, "ok");
    } catch (e) {
      msg = (e as Error).message;
    }
    for (const want of ["needs a name", "needs an icon", "needs a description", "longer than 40", `"Bad Id" isn't an app id`, "3 isn't an app id", "Rule 1: on must name", "Rule 1: then must be", "Rule 2 must be an object"]) expect(msg).toContain(want);
    expect(() => parsePack({ ...file, rules: [file.rules[0], file.rules[0]] }, "m")).toThrow(`another rule has the id "share-decisions"`);
    expect(() => parsePack(file, "Not An Id")).toThrow("lowercase letters");
  });

  it("warns about keys it doesn't know and leaves them out, so a newer pack still works", () => {
    const { pack, warnings } = parsePack({ ...file, color: "#fff", rules: [{ ...file.rules[0], mood: "calm", enabled: true }], apps: [...file.apps, "decision-log"] }, "meetings");
    expect(warnings).toEqual(expect.arrayContaining([`unknown key "color" left out (a newer Utopia may use it)`, `Rule 1: unknown key "mood" left out`, "Rule 1: rules arrive switched off, whatever enabled says", "apps: an app is listed twice; it's got once"]));
    expect(pack).not.toHaveProperty("color");
    expect(pack.rules[0]).not.toHaveProperty("mood");
    expect(pack.rules[0]).not.toHaveProperty("enabled");
    expect(pack.apps).toEqual(APPS.slice(0, 3));
  });

  it("keeps the rule keys Workflows knows: triggers other than a save, set and run", () => {
    const timed = { id: "t", when: "time", every: "day", at: "08:00", days: ["mon"], run: "meeting-action-items/clearDone" };
    const low = { id: "b", when: "battery", below: 20, charging: false, then: "notify", text: "Low" };
    const done = { id: "c", when: "changed", on: "meeting-action-items/items", field: "done", is: "true", set: { note: "closed" } };
    const { pack, warnings } = parsePack({ ...file, rules: [timed, low, done] }, "meetings");
    expect(warnings).toEqual([]);
    expect(pack.rules).toEqual([timed, low, done]);
    expect(() => parsePack({ ...file, rules: [{ id: "x", when: "time", run: 3, below: "low", days: "mon" }] }, "m")).toThrow(/run must name[\s\S]*days must be a list[\s\S]*below must be a number/);
  });
});

describe("packs.json at publish", () => {
  const src = mkdtempSync(join(tmpdir(), "packs-src-")), out = mkdtempSync(join(tmpdir(), "packs-out-"));
  afterAll(() => [src, out].forEach((d) => rmSync(d, { recursive: true, force: true })));

  it("keeps checked packs, skips and reports apps the catalog lacks, leaves out broken packs", () => {
    writeFileSync(`${src}/meetings.pack.json`, JSON.stringify({ ...file, apps: [...file.apps, "not-published"] }));
    writeFileSync(`${src}/empty.pack.json`, JSON.stringify({ ...file, apps: ["not-published"], rules: [] }));
    writeFileSync(`${src}/broken.pack.json`, "{ not json");
    writeFileSync(`${src}/README.md`, "not a pack");
    const have = new Set(["meeting-agenda-notes", "meeting-action-items"]); // decision-log isn't published: its rule goes too
    const { packs: got, notes } = writePacks(src, out, have);
    const json = JSON.parse(readFileSync(`${out}/packs.json`, "utf8"));
    expect(json.count).toBe(1);
    expect(json.packs).toEqual(got);
    expect(got[0]).toMatchObject({ id: "meetings", apps: ["meeting-agenda-notes", "meeting-action-items"] });
    expect(got[0].rules.map((r: { id: string }) => r.id)).toEqual(["new-actions"]);
    expect(notes).toEqual(expect.arrayContaining(["meetings.pack.json: skipped decision-log, not-published: not in the catalog", "meetings.pack.json: skipped 1 rule(s) whose apps aren't in the catalog", "empty.pack.json: left out: none of its apps are in the catalog"]));
    expect(notes.some((n) => n.startsWith("broken.pack.json: left out:"))).toBe(true);
    expect(parsePack(json.packs[0]).pack).toEqual(got[0]); // what the web app reads back parses the same
  });

  it("every pack in packs/ passes against the apps in apps/, warning-free", () => {
    const files = readdirSync("packs").filter((f) => f.endsWith(".pack.json")).map((f): [string, string] => [f, readFileSync(`packs/${f}`, "utf8")]);
    const { packs: all, notes } = catalogPacks(files, new Set(catalogV2().map((p) => p.utopia.id)));
    expect(notes).toEqual([]);
    expect(all.length).toBe(files.length);
    for (const id of all.flatMap((k) => k.apps)) expect(() => load(id)).not.toThrow();
  });
});

describe("Get pack", () => {
  it("installs each app, files them in a new folder, adds the rules switched off, and grants nothing", async () => {
    const g = await getPack(meetings, listings());
    expect(g).toMatchObject({ got: APPS, had: [], skipped: [], rules: 2, folder: "Meetings" });
    expect(library.ids().sort()).toEqual([...APPS].sort());
    expect(folders()).toEqual([expect.objectContaining({ name: "Meetings", apps: APPS.slice(0, 3) })]); // Workflows comes for the rules, outside the folder
    expect(rules()).toEqual([
      expect.objectContaining({ id: "pack:meetings:share-decisions", on: "decision-log/decisions", then: "meeting-action-items/actions", enabled: false }),
      expect.objectContaining({ id: "pack:meetings:new-actions", then: "notify", enabled: false }),
    ]);
    for (const id of APPS) {
      expect(library.granted(id)).toBe(false); // each app asks on first open
      expect(library.flows(id)).toBe(false); // nor opted in to workflows
    }
    expect(told(g)).toEqual({ done: "Got Meetings: 3 apps in Meetings, 2 rules in Workflows, off until you turn them on" });
  });

  it("a rule does nothing until you turn it on and approve it", async () => {
    await getPack(meetings, listings());
    ["decision-log", "meeting-action-items"].forEach((id) => library.setFlows(id, true));
    const { runFlows } = await import("@utopia/runner/flows");
    const land = (id: string) => runFlows("decision-log", { decisions: [] }, { decisions: [{ id, decision: "Ship it" }] });
    land("d1");
    expect(library.data("meeting-action-items")).toBeUndefined();
    library.save("workflows", { ...library.data("workflows")!, flows: rules().map((r) => ({ ...r, enabled: r.id === "pack:meetings:share-decisions" })) });
    land("d1b");
    expect(library.data("meeting-action-items")).toBeUndefined(); // from the catalog: on, but it waits for the person's review
    (await import("@utopia/runner/flows")).approveFlow("pack:meetings:share-decisions");
    land("d2");
    expect((library.data("meeting-action-items")?.actions as { action: string }[]).at(-1)?.action).toBe("Share decision: Ship it");
  });

  it("a pack naming an app Discover doesn't have gets the rest and says what it skipped", async () => {
    const k: Pack = { ...meetings, apps: [...meetings.apps.slice(1), "time-machine"], rules: [...meetings.rules, { id: "tm", name: "Back in time", on: "time-machine/trips", then: "notify" }] };
    const g = await getPack(k, listings().filter((p) => p.utopia.id !== "meeting-agenda-notes"));
    expect(g.got).toEqual(["meeting-action-items", "decision-log", "workflows"]);
    expect(g.skipped).toEqual(["time-machine (it isn't in Discover)", `the rule "Back in time" (it needs time-machine)`]);
    expect(library.get("time-machine")).toBeNull();
    expect(folders()[0].apps).toEqual(["meeting-action-items", "decision-log"]);
    expect(rules().map((r) => r.id)).toEqual(["pack:meetings:share-decisions", "pack:meetings:new-actions"]);
    expect(told(g).problem).toBe(`Skipped: time-machine (it isn't in Discover); the rule "Back in time" (it needs time-machine).`);
  });

  it("with no Workflows to hold them, the apps still come and the rules are skipped, said so", async () => {
    const g = await getPack(meetings, listings().filter((p) => p.utopia.id !== "workflows"));
    expect(g).toMatchObject({ got: APPS.slice(0, 3), rules: 0, skipped: ["its rules (they live in Workflows: it isn't in Discover)"] });
    expect(library.data("workflows")).toBeUndefined();
  });

  it("a refused download skips that app only", async () => {
    const real = globalThis.fetch;
    globalThis.fetch = (async () => ({ json: async () => ({ name: "x" }) })) as unknown as typeof fetch;
    try {
      const swapped = listings().map((p) => (p.utopia.id === "decision-log" ? { ...p, url: "https://u.test/decision-log.utopia.json" } : p));
      const g = await getPack(meetings, swapped);
      expect(g.skipped).toEqual([expect.stringMatching(/^Decision Log \(.+\)$/), `the rule "Share each decision" (it needs Decision Log)`]);
      expect(library.get("decision-log")).toBeNull();
      expect(rules().map((r) => r.id)).toEqual(["pack:meetings:new-actions"]);
    } finally {
      globalThis.fetch = real;
    }
  });

  it("getting it twice makes one folder and adds each rule once, keeping your changes", async () => {
    await getPack(meetings, listings());
    library.save("workflows", { ...library.data("workflows")!, flows: rules().map((r) => (r.id === "pack:meetings:new-actions" ? { ...r, enabled: true } : r)) }); // you turned one on
    library.remove("decision-log");
    const g = await getPack(meetings, listings());
    expect(g).toMatchObject({ got: ["decision-log"], had: ["meeting-agenda-notes", "meeting-action-items"], rules: 0 });
    expect(folders()).toHaveLength(1);
    expect(folders()[0].apps).toEqual(APPS.slice(0, 3));
    expect(rules().map((r) => [r.id, r.enabled])).toEqual([["pack:meetings:share-decisions", false], ["pack:meetings:new-actions", true]]);
    const again = await getPack(meetings, listings());
    expect(told(again).done).toBe("You already have Meetings: 3 apps in Meetings");
  });

  it("files into your folder of the same name instead of making another", async () => {
    const mine = newFolder("  meetings ", "workflows");
    await getPack(meetings, listings());
    expect(folders()).toEqual([expect.objectContaining({ id: mine, apps: ["workflows", ...APPS.slice(0, 3)] })]);
  });

  it("leaves an app you already filed in your own folder", async () => {
    await getPack(meetings, listings());
    const work = newFolder("Work", APPS[0]); // moved out of Meetings by hand
    await getPack(meetings, listings());
    expect(folders().find((f) => f.id === work)?.apps).toEqual([APPS[0]]);
    expect(folders().find((f) => f.name === "Meetings")?.apps).toEqual(APPS.slice(1, 3));
  });

  it("Discover reads the web catalog's packs.json and leaves out a pack that doesn't read", async () => {
    const real = globalThis.fetch;
    globalThis.fetch = (async (u: string) => ({ json: async () => (String(u).endsWith("/catalog/packs.json") ? { packs: [meetings, { id: "bad" }] } : {}) })) as unknown as typeof fetch;
    try {
      expect(await packs()).toEqual([meetings]);
    } finally {
      globalThis.fetch = real;
    }
  });
});
