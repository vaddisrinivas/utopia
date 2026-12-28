// @vitest-environment jsdom
// The one gate for what leaves an app's own screen (ADR 0188, runtime/shut.ts mayShow): each place that once let a locked app, a locked entry, an app closed to AI or a managed workspace's app through.
import { beforeEach, expect, it, vi } from "vitest";
import { unzipSync } from "fflate";
import { keygen, sign } from "@utopia/spec/sign";

vi.mock("@utopia/util/switches.json", () => import("./support/switchesOn")); // these features may ship switched off
const clip = vi.hoisted(() => ({ text: "" }));
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-manipulator", "expo-image-picker", "expo-location", "expo-media-library", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech", "expo-web-browser"]) vi.doMock(m, () => ({}));
vi.doMock("expo", async () => ({ ...(await vi.importActual<object>("expo-modules-core")), requireOptionalNativeModule: () => null, reloadAppAsync: async () => undefined, isRunningInExpoGo: () => false }));
vi.doMock("expo-router", () => ({ router: { push: vi.fn(), replace: vi.fn(), canDismiss: () => false }, usePathname: () => "/settings/devices", useLocalSearchParams: () => ({}), useNavigation: () => ({ canGoBack: () => true }), Stack: { Screen: () => null } }));
vi.doMock("expo-clipboard", () => ({ setStringAsync: async (t: string) => void (clip.text += t), getStringAsync: async () => "" }));
const sent = vi.hoisted(() => ({ files: [] as string[], toast: "", said: [] as string[] }));
vi.mock("@utopia/sync/files", async (orig) => ({ ...(await orig<object>()), sendFile: async (_n: string, text: string | Uint8Array) => (sent.files.push(typeof text === "string" ? text : Object.values(unzipSync(text)).map((b) => new TextDecoder().decode(b)).join("\n")), true) }));
vi.mock("@utopia/device/device", async (orig) => ({ ...(await orig<object>()), native: async (_k: string, a: unknown) => void sent.said.push(JSON.stringify(a)), linkFor: (_p: unknown, data?: unknown) => JSON.stringify(data) }));
vi.mock("@utopia/core/ui", async (orig) => ({ ...(await orig<object>()), toast: (m: string) => void (sent.toast = m) }));
const { library } = await import("@utopia/device/device"), { dropRules, takeRules } = await import("@utopia/net/manage");
const { mayShow, setShutCheck } = await import("@utopia/runtime/shut");
const { open } = await import("@utopia/sync/channel"), { setFormat } = await import("@utopia/sync/publish");
const { setLinks } = await import("@utopia/runtime/runlink"), { heardHere } = await import("@utopia/net/rules");
const { scope } = await import("../src/shell/capabilities");
const { SYSTEM } = await import("../src/shell/sys"), { outJson } = await import("@utopia/import/notionBridge");
const boss = keygen(), SECRET = "takings 912", OPEN = "plain words";
const pkg = (id: string, more = {}) => ({ name: id, description: "", utopia: { v: 1, id, actions: { up: [{ set: "/n", value: 1 }], ...(id === "door" ? {} : { lock: [{ op: "native", name: "unlock", args: { reason: "Lock it" }, into: "/ui/ok" }] }) }, lists: { rows: { title: "text", locked: "bool" } }, ...more }, messages: [{ version: "1.0", createSurface: { surfaceId: "main", catalogId: "https://utopia.dev/catalog/v1", dataModel: { n: 0, rows: [] }, components: [{ id: "root", component: "Text", text: "x" }] } }] }) as never;
const locked = (id: string) => setShutCheck(() => false, (x) => x === id); // locked, and open just now
const managed = (more: object = {}) => expect(takeRules(sign({ v: 1 as const, ws: "shop", wsName: "Shop", holds: ["till"], by: "Asha", to: "me", n: Date.now(), group: "g", name: "Counter", limits: { scope: "workspace" as const, ...more } }, boss.secret), boss.key, "me")).toBe("");
beforeEach(() => {
  dropRules("shop"); localStorage.clear(); setShutCheck(() => false, () => false); heardHere.has = () => true;
  localStorage.setItem("utopia:wsIds", '["shop"]'); localStorage.setItem("utopia:ws:shop", '{"id":"shop","apps":["till"]}');
  library.setSync({ relay: "http://127.0.0.1:9", code: "clos-aaaa-bbbb-cccc-dddd" }); library.syncSoon = (() => undefined) as never;
  library.install(pkg("till", { shares: ["rows"] })); library.install(pkg("diary", { reads: ["till.rows"] }));
  for (const id of ["till", "diary"]) { library.grant(id); setLinks(id, true); }
  library.save("till", { n: 0, rows: [{ id: "a", title: SECRET, locked: true }, { id: "b", title: OPEN }] });
});

it("the gate: open, shut, locked but open, managed, closed to AI, a locked entry, and no where it can't tell", async () => {
  await import("@utopia/ai/ai");
  const at = ["here", "sent", "ai", "kept", "app:diary"] as const, see = (row?: object) => at.map((p) => mayShow("till", p, row));
  expect(see()).toEqual([true, true, true, true, true]);
  expect(see({ locked: true })).toEqual([false, false, false, false, false]);
  locked("till"); expect(see()).toEqual([true, true, true, false, true]);
  setShutCheck(() => true, () => true); expect(see()).toEqual([false, false, false, false, false]);
  setShutCheck(() => false, () => false); managed({ deny: ["ai"] }); expect(see()).toEqual([true, true, false, false, false]);
  expect([mayShow("gone", "here"), mayShow("diary", "moon" as never), mayShow("", "kept"), mayShow("sys-home", "kept")]).toEqual([false, false, true, true]);
});
it("the assistant's search has nothing of an app closed to AI", async () => {
  await import("@utopia/ai/ai"); const { buildIndex } = await import("@utopia/runtime/search"), see = () => JSON.stringify(buildIndex());
  expect(see()).toContain(OPEN); managed({ deny: ["ai"] }); expect(see()).not.toContain(OPEN);
});
it("another app reads a list without the entries locked one by one, and taking one row out keeps them", () => {
  const got = [open("diary").linked(), open("diary").read("till.rows")];
  expect(JSON.stringify(got).match(/plain words/g)).toHaveLength(2); expect(JSON.stringify(got)).not.toContain(SECRET);
  open("till").remove("till.rows", "b"); expect(JSON.stringify(library.data("till"))).toContain(SECRET);
});
it("another app that listens to a list hears it without them", async () => {
  const { startChannel } = await import("@utopia/sync/channel"), stop = startChannel(), heard: unknown[] = [], off = open("diary").subscribe("till.rows", (m) => heard.push(m));
  library.save("till", { ...library.data("till"), rows: [...(library.data("till")!.rows as never[]), { id: "c", title: "third" }] } as never);
  expect(JSON.stringify(heard)).toContain("third"); expect(JSON.stringify(heard)).not.toContain(SECRET); off(); stop();
});
it("a public page of a list has no locked entry", async () => {
  const out: string[] = [], net = (async (_u: string, o?: RequestInit) => (out.push(String(o?.body ?? "")), new Response("{}", { status: 200 }))) as typeof fetch;
  await setFormat("till", "rows", "json", true, net); expect(out.join()).toContain(OPEN); expect(out.join()).not.toContain(SECRET);
});
it("neither has a CSV file or a ZIP, which say so, a link with the data in it or a Notion file", async () => {
  const sys = scope(["library.qr"], true);
  const p = library.get("till")!, typed = { ...p, utopia: { ...p.utopia, data: { schema: { type: "object", properties: { rows: { type: "array", items: { type: "object", properties: { title: { type: "string" } } } } } } } } };
  await SYSTEM.appsettings.run!("library.export", { id: "till", list: "rows" }, { id: "till" });
  expect(sent.toast).toMatch(/Not in this file: locked entries/); sent.toast = "";
  await SYSTEM.appsettings.run!("library.exportZip", { id: "till" }, { id: "till" }); expect(sent.files).toHaveLength(2);
  expect(sent.toast).toMatch(/Not in this file: locked entries/); sent.toast = "";
  const link = String(await sys.run("library.qr", { id: "till", data: true })); expect(sent.toast).toMatch(/Not in this link: locked entries/);
  for (const out of [...sent.files, link, JSON.stringify(outJson(typed as never))]) { expect.soft(out).toContain(OPEN); expect.soft(out).not.toContain(SECRET); }
});
it("a quick action's own label and a widget's own title, of an app locked but open just now: the system gets names", async () => {
  const { withApps } = await import("@utopia/device/quick"), { widgetsSnapshot } = await import("@utopia/device/widgetNodes"), { custom, grants } = await import("@utopia/device/widgets"), { page } = await import("@utopia/device/page");
  localStorage.setItem("utopia:quick", JSON.stringify([{ key: "k", label: SECRET, ask: { do: "run", app: "till", action: "up" } }])); grants.set("both", "till", true);
  custom.save({ id: "both", title: SECRET, sizes: ["s"], components: [{ id: "root", component: "Text", text: "x" }], sources: [{ app: "till", paths: ["/rows"] }], buttons: [{ label: SECRET, app: "till", action: "up" }] } as never);
  page.set([{ id: "2", type: "widget", app: "yours", widget: "both", size: "s" }]);
  const all = () => JSON.stringify([withApps(), widgetsSnapshot(8, () => "k")]);
  expect(all().match(/takings 912/g), "control").toHaveLength(3); locked("till"); expect(all()).not.toContain(SECRET);
});
it("the watch and the car read out no inbox line of a locked app, and still those of Utopia and of an open one", async () => {
  const { glance } = await import("@utopia/device/glance"); for (const app of ["till", "diary", "backup"]) library.note({ app, title: `line of ${app}`, body: "" });
  const see = () => glance(20, true).messages.map((m) => m.title).sort(); expect(see()).toEqual(["line of backup", "line of diary", "line of till"]);
  locked("till"); expect(see()).toEqual(["line of backup", "line of diary"]);
});
it("a rule: a locked entry starts none, and a locked app's item is not in what it notifies or says", async () => {
  const { runFlows } = await import("@utopia/runner/flows"), said = sent.said;
  localStorage.setItem("utopia:flows:till", "true");
  library.save("workflows", { flows: [{ id: "r", name: "r", on: "till/rows", then: "notify", text: "New: {title}" }] } as never);
  const go = async () => { said.length = 0; runFlows("till", { rows: [] }, library.data("till")!); await new Promise((r) => setTimeout(r, 30)); return said.join(); };
  const open = await go(); expect(open).toContain(OPEN); expect(open).not.toContain(SECRET);
  locked("till"); const shut = await go(); expect(shut).toContain("till"); expect(shut).not.toContain(OPEN);
});
it("a rule that sends a locked app's item to an outside service: only while the app is open, and its screen says so", async () => {
  const { sendsLocked, testFlow } = await import("@utopia/runner/flows"), rule = { id: "r", name: "r", on: "till/rows", then: "connector:notion/addPage", item: { text: "{title}" } } as never;
  localStorage.setItem("utopia:flows:till", "true"); expect(sendsLocked(rule)).toBe("");
  locked("till"); expect(testFlow(rule)).toMatchObject({ ok: true, text: expect.stringContaining(OPEN) }); expect(sendsLocked(rule)).toMatch(/locked app \(till\) to notion/);
  setShutCheck((x) => x === "till", (x) => x === "till"); expect(testFlow(rule)).toMatchObject({ ok: false }); expect(JSON.stringify(testFlow(rule))).not.toContain(OPEN);
});
it("a rule on an event: the topic's app counts whatever `on` says, no entry locked one by one goes along, and an app that hears a locked one counts as it", async () => {
  const { onTopic, sendsLocked, testFlow } = await import("@utopia/runner/flows"), said = sent.said;
  const rule = { id: "e", name: "e", when: "event", on: "other/rows", topic: "till.rows", then: "notify", text: "New: {text}{title}" };
  library.install(pkg("other"));
  localStorage.setItem("utopia:flows:till", "true"); library.save("workflows", { flows: [rule] } as never);
  const go = async (data: unknown) => { said.length = 0; onTopic({ topic: "till.rows", from: "till", data } as never); await new Promise((r) => setTimeout(r, 30)); return said.join(); };
  const rows = library.data("till")!.rows as unknown[], open = await go(rows);
  expect(open).toContain(OPEN); expect(open).not.toContain(SECRET);
  expect(await go(rows.find((r) => (r as { locked?: boolean }).locked))).toBe(""); // a locked entry alone starts nothing
  locked("till"); expect(await go(rows)).not.toContain(OPEN);
  const out = { ...rule, then: "connector:notion/addPage", item: { text: "{title}" } } as never;
  expect(sendsLocked(out)).toMatch(/\(till\) to notion/);
  setShutCheck((x) => x === "till", (x) => x === "till"); expect(testFlow(out)).toMatchObject({ ok: false, text: expect.stringMatching(/locked/) });
  const ear = library.get("other")!, was = ear.utopia.subscribes; ear.utopia.subscribes = ["till.rows"];
  try { expect(sendsLocked({ id: "h", name: "h", on: "other/rows", then: "connector:notion/addPage" } as never)).toMatch(/\(till\) to notion/); } finally { ear.utopia.subscribes = was; }
});

it("the four apps that lock entries one by one are known as such, once installed", async () => {
  const { openRows } = await import("@utopia/runtime/shut"), { readFileSync } = await import("node:fs"), { parsePackage } = await import("@utopia/runtime/package");
  for (const id of ["notes", "notes-quick-pad", "daily-journal", "mood-journal"]) { library.install(parsePackage(JSON.parse(readFileSync(`apps/${id}.utopia.json`, "utf8")))); expect(openRows([{ locked: true }], id), id).toEqual([]); }
});
it("a person's own field named `locked` hides nothing: only an app that asks for the device's check locks its entries", async () => {
  library.install(pkg("door", { shares: ["rows"] })); library.grant("door"); setLinks("door", true); library.install(pkg("ear", { reads: ["door.rows"] })); library.grant("ear"); setLinks("ear", true);
  library.save("door", { n: 0, rows: [{ id: "f", title: "Front door", locked: true }] });
  expect(mayShow("door", "ai", { locked: true })).toBe(true); expect(JSON.stringify(open("ear").read("door.rows"))).toContain("Front door");
  sent.files.length = 0; sent.toast = ""; await SYSTEM.appsettings.run!("library.export", { id: "door", list: "rows" }, { id: "door" });
  expect(sent.files.join("")).toContain("Front door"); expect(sent.toast).not.toMatch(/locked entries/);
});
it("what was sent without its locked entries and is taken back with Replace leaves them where they are; a row the file has too is the file's", async () => {
  const { receive } = await import("@utopia/device/sharing"), { showData, keepLocked } = await import("@utopia/runtime/shut"), all = library.data("till")!, rows = () => (library.data("till")!.rows as { id: string; title: string }[]).map((r) => `${r.id}:${r.title}`).sort();
  receive({ pkg: library.get("till")!, data: { ...showData("till", "sent", all)!, rows: [{ id: "b", title: "edited" }] } } as never, { data: "replace" });
  expect(rows()).toEqual([`a:${SECRET}`, "b:edited"]);
  receive({ pkg: library.get("till")!, data: { n: 1, rows: [{ id: "a", title: "from the file" }] } } as never, { data: "replace" }); expect(rows()).toEqual(["a:from the file"]);
  expect(keepLocked("till", all, { n: 2 })).toEqual({ n: 2, rows: [(all.rows as unknown[])[0]] }); // a file without the list
});
it("an opened locked entry's text on the screen, a form or a view goes nowhere either", async () => {
  const { showData } = await import("@utopia/runtime/shut"); await import("@utopia/ai/ai");
  const d = { rows: [{ id: "b", title: OPEN }], ui: { body: SECRET }, view: { page: { body: SECRET } }, draft: { body: SECRET } };
  for (const at of ["ai", "sent", "kept"] as const) expect(showData("till", at, d), at).toEqual({ rows: d.rows });
});
it("Notes' own way to Notion holds no locked note", () => {
  library.install(pkg("notes")); library.save("notes", { pages: [{ id: "a", title: SECRET, body: "x", locked: true }, { id: "b", title: OPEN, body: "y" }] } as never);
  const out = JSON.stringify(outJson(library.get("notes")!)); expect(out).toContain(OPEN); expect(out).not.toContain(SECRET);
});
it("a rule's step title and what a locked app's action gave are masked in what it notifies", async () => {
  const { onTopic } = await import("@utopia/runner/flows"), said = sent.said; localStorage.setItem("utopia:flows:till", "true"); locked("till");
  library.save("workflows", { flows: [{ id: "s", name: "s", on: "till/rows", steps: [{ then: "notify", title: "New {title}", text: "{title}" }] }] } as never);
  said.length = 0; onTopic({ topic: "till.rows", from: "till", before: [], data: library.data("till")!.rows } as never); await new Promise((r) => setTimeout(r, 50));
  expect(said.join()).toContain("till"); expect(said.join()).not.toContain(OPEN);
});
it("two versions of a locked entry are not sent to an AI", async () => {
  const { propose } = await import("@utopia/sync/conflicts");
  await expect(propose({ app: "till", path: "till/rows/a/title", keep: "x", other: "y", at: 1 } as never)).rejects.toThrow(/locked/i);
});
it("a lock holds when another file takes the app's id or its data, and in an app whose own page asks for the check; a door app with an action named unlock stays plain", async () => {
  const { showData } = await import("@utopia/runtime/shut"), { APP_KEYS } = await import("@utopia/util/keys"), rows = [{ id: "a", title: SECRET, locked: true }], out = (id: string) => JSON.stringify(showData(id, "sent", library.data(id)));
  const bare = (id: string, more = {}) => { const p = pkg(id, more) as unknown as { utopia: { actions: Record<string, unknown> } }; delete p.utopia.actions.lock; return p as never; };
  library.install(bare("till", { data: { n: 1 } }), "Before a replace"); expect(out("till")).not.toContain(SECRET);
  for (let i = 0; i < 9; i++) library.install(bare("till", { data: { n: i + 2 } }), "Before an update"); // History has let the one with the lock go
  expect(JSON.stringify(library.history("till"))).not.toContain('"unlock"'); expect(out("till")).not.toContain(SECRET);
  expect(APP_KEYS.rowLock).toEqual({ dies: true, kept: true, moves: true });
  library.save("diary", { n: 0, rows } as never); library.install(bare("folded", { replaces: ["diary"] }), "", true); expect(library.data("folded")!.rows).toHaveLength(1); expect(out("folded")).not.toContain(SECRET);
  library.install(bare("page", { note: "<script>utopia.native('unlock',{}).then(show)</script>" })); library.save("page", { rows } as never); expect(out("page")).not.toContain(SECRET);
  library.install(bare("gate", { actions: { unlock: [{ op: "native", name: "haptic" }] } })); library.save("gate", { rows } as never); expect(out("gate")).toContain(SECRET);
});
it("Replace keeps a locked entry that has no id, also when the file has rows without one", async () => {
  const { keepLocked } = await import("@utopia/runtime/shut"), old = { title: SECRET, locked: true };
  expect(keepLocked("till", { rows: [old] }, { rows: [{ title: "new" }] }).rows).toEqual([{ title: "new" }, old]);
});
it("the form being filled in is not told to the assistant in an app with a locked entry: it can be that entry's", async () => {
  const { hereText } = await import("@utopia/ai/here"), at = { path: "/app/till", app: "till", draft: { body: SECRET } };
  expect(hereText(at)).not.toContain(SECRET);
  library.save("till", { n: 0, rows: [{ id: "b", title: OPEN }] }); expect(hereText(at)).toContain(SECRET); // nothing locked: as before
});
