// @vitest-environment jsdom
// An app the manager closed (ADR 0172) stays closed on every way in, also one that asks for no permission: links, headless runs, voice, search, Home, the assistant.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { keygen, sign } from "@utopia/spec/sign";
import { library } from "@utopia/device/device";
import { shownApps, showsWidget, hushed } from "@utopia/device/modes";
import { voiceIndex } from "@utopia/device/voice";
import { hasCode, pass, settingsOpen } from "@utopia/device/lock";
import { ask } from "@utopia/ai/ai";
import { allowed } from "@utopia/runtime/ran";
import { refuse, setLinks } from "@utopia/runtime/runlink";
import { buildIndex } from "@utopia/runtime/search";
import { isShut } from "@utopia/runtime/shut";
import { setHeld, takeRules } from "@utopia/net/manage";
import type { Limits } from "@utopia/net/rules";
import { pref } from "../src/shell/commands";
vi.mock("@utopia/util/switches.json", () => import("./support/switchesOn")); // these features may ship switched off

vi.mock("expo-router", () => ({ router: { push: vi.fn(), replace: vi.fn(), back: vi.fn() } }));
const owner = keygen();
let n = 0;
const rule = (limits: Limits) => expect(takeRules(sign({ v: 1 as const, ws: "shop", wsName: "Shop", holds: ["till"], by: "Asha", to: "me", n: ++n, group: "g", name: "Counter", limits }, owner.secret), owner.key, "me")).toBe("");
const plain = (id: string) => ({ name: id, description: "", utopia: { v: 1, id, actions: { up: [{ set: "/n", value: 1 }] }, lists: { rows: { title: "text" } } }, messages: [{ version: "1.0", createSurface: { surfaceId: "main", catalogId: "https://utopia.dev/catalog/v1", dataModel: { n: 0, rows: [] }, components: [{ id: "root", component: "Text", text: "x" }] } }] }) as never;
beforeEach(() => {
  localStorage.clear();
  localStorage.setItem("utopia:wsIds", '["shop"]');
  localStorage.setItem("utopia:ws:shop", '{"id":"shop","apps":["till"]}');
  for (const id of ["till", "diary"]) { library.install(plain(id)); library.grant(id); setLinks(id, true); library.save(id, { n: 0, rows: [{ id: "a", title: `row of ${id}` }] }); }
});

it("closed apps can't be reached, open ones as before", () => {
  const ways = (id: string) => [allowed(library.get(id)!), refuse({ app: id, action: "up", event: {} }), voiceIndex().apps.some((a) => a.id === id), buildIndex().some((i) => JSON.stringify(i).includes(`row of ${id}`)), shownApps(library.all()).some((a) => a.utopia.id === id), showsWidget(id), hushed(id, "urgent"), isShut(id)];
  const open = [true, "ask", true, true, true, true, false, false];
  expect(ways("diary")).toEqual(open);
  rule({ scope: "all", apps: ["till"] });
  expect(ways("till")).toEqual(open);
  expect(ways("diary")).toEqual([false, "diary is turned off by whoever manages this device.", false, false, false, false, true, true]);
  expect((library.data("diary") as { rows: unknown[] }).rows).toHaveLength(1); // its data is not touched
});
it("AI off for some apps only", async () => {
  rule({ scope: "workspace", deny: ["ai"] });
  const ai = { name: "x", reply: async () => "yes" } as never;
  await expect(ask(ai, "?", "till")).rejects.toThrow(/turned off/);
  expect(await ask(ai, "?", "diary")).toBe("yes");
});
it("a fixed look stays; the person's own choices beside it still change", () => {
  rule({ scope: "all", look: { textScale: "large" } });
  pref("utopia:textScale", "small");
  expect(localStorage.getItem("utopia:textScale")).toBe("large");
});
it("the counter needs a check to leave it, a lost device can't be opened here", async () => {
  rule({ scope: "all", one: "till" });
  expect([hasCode(), settingsOpen()]).toEqual([true, false]);
  setHeld({ by: "Asha's phone", at: 1 });
  expect([await pass(), await pass("1234"), settingsOpen()]).toEqual([false, false, false]);
});
it("a lock on a workspace-only device: every way to its apps and their data is closed, Personal stays open", async () => {
  const { shutApps } = await import("@utopia/net/manage"), { open } = await import("@utopia/sync/channel");
  const till = library.get("till")!, diary = library.get("diary")!;
  library.install({ ...till, utopia: { ...till.utopia, shares: ["rows"] } } as never); library.grant("till");
  library.install({ ...diary, utopia: { ...diary.utopia, reads: ["till.rows"], subscribes: ["till.rows"] } } as never); library.grant("diary");
  const reads = () => JSON.stringify([open("diary").linked(), (() => { try { return open("diary").read("till.rows"); } catch { return "refused"; } })()]);
  const ways = (id: string) => [allowed(library.get(id)!), refuse({ app: id, action: "up", event: {} }), voiceIndex().apps.some((a) => a.id === id), buildIndex().some((i) => JSON.stringify(i).includes(`row of ${id}`)), shownApps(library.all()).some((a) => a.utopia.id === id), showsWidget(id), isShut(id)];
  expect(reads(), "nobody manages it: the other app reads what was agreed").toContain("row of till");
  rule({ scope: "workspace" }); expect(reads(), "managed: a personal app gets nothing of it, the yes from before included").not.toContain("row of till");
  shutApps("shop", "Asha");
  expect(ways("till")).toEqual([false, "till is turned off by whoever manages this device.", false, false, false, false, true]);
  expect(reads(), "locked: no other app hands it out").not.toContain("row of till");
  expect(ways("diary")).toEqual([true, "ask", true, true, true, true, false]);
  expect((library.data("till") as { rows: unknown[] }).rows, "nothing is deleted").toHaveLength(1);
  shutApps("shop", ""); expect(reads()).not.toContain("row of till"); expect(ways("till")).toEqual(ways("diary"));
});
it.each(["a manager's lock", "an order to the person's own device"])("%s: nothing goes in, and no workflow reads or changes it", async (why) => {
  const { shutApps } = await import("@utopia/net/manage"), { open, inbound, USER } = await import("@utopia/sync/channel"), { onTopic, testFlow } = await import("@utopia/runner/flows");
  const flow = (f: object) => library.save("workflows", { flows: [{ id: "f", name: "Copy", ...f }] }), rows = (id: string) => (library.data(id) as { rows: unknown[] }).rows.length;
  for (const id of ["till", "diary"]) localStorage.setItem(`utopia:flows:${id}`, "true");
  const heard: string[] = [], off = open(USER).subscribe("till.rows", (m) => heard.push(m.topic));
  const into = () => { flow({ on: "diary/rows", then: "till/rows", item: { title: "{title}" } }); onTopic({ topic: "diary.rows", from: "diary", data: [{ id: "b", title: "new" }], before: [] } as never); };
  into(); expect(rows("till"), "open: the workflow adds").toBe(2);
  expect(testFlow({ id: "f", on: "till/rows", then: "diary/rows", item: { title: "{title}" } } as never).ok).toBe(true);
  if (why.startsWith("a manager")) { rule({ scope: "workspace" }); shutApps("shop", "Asha"); } else setHeld({ by: "Mac", at: 1 });
  into(); expect(rows("till")).toBe(2);
  expect(JSON.stringify(testFlow({ id: "f", on: "till/rows", then: "diary/rows", item: { title: "{title}" } } as never))).not.toContain("row of till");
  expect(open(USER).read("till.rows")).toBeNull();
  expect(() => open(USER).write("till.rows", [])).toThrow(/closed on this device/); expect(() => open(USER).remove("till.rows")).toThrow(/closed on this device/);
  expect(() => inbound("webhook", "till.ping", {}, () => true)).toThrow(/closed on this device/);
  heard.length = 0; library.save("till", { n: 0, rows: [] }); expect(heard).toEqual([]); off();
  setHeld(null);
});
it("a rule on an event of an app somebody else manages here doesn't run, and says why", async () => {
  const { cantRun, onTopic } = await import("@utopia/runner/flows"), f = { id: "e", name: "Ping", when: "event", topic: "till.ping", then: "diary/rows", item: { title: "{title}" } };
  for (const id of ["till", "diary"]) localStorage.setItem(`utopia:flows:${id}`, "true");
  const ping = (title: string) => { library.save("workflows", { flows: [f] }); onTopic({ topic: "till.ping", from: "till", data: { id: title, title } } as never); return (library.data("diary") as { rows: unknown[] }).rows.length; };
  expect(ping("one"), "nobody manages it: it runs").toBe(2);
  rule({ scope: "workspace" });
  expect(ping("two")).toBe(2);
  expect(cantRun(f as never)).toMatch(/someone else manages/);
  Object.assign(f, { on: "diary/rows" }); // naming a list of one's own beside it changes nothing
  expect(ping("three")).toBe(2);
});
describe.each(["a manager's lock", "an order to the person's own device"])("%s closes the ways out through what stays open", (why) => {
  const close = async () => { const { shutApps } = await import("@utopia/net/manage"); if (why.startsWith("a manager")) { rule({ scope: "workspace" }); shutApps("shop", "Asha"); } else setHeld({ by: "Mac", at: 1 }); };
  const sys = async () => (await import("../src/shell/sys/history"), await import("../src/shell/sys/requests"), await import("../src/shell/capabilities")).scope(["requests", "history", "requests.accept"], true);
  const row = "row of till", titles = () => (library.data("till") as { rows: { title: string }[] }).rows.map((r) => r.title);
  it("a published list: nothing goes to the relay, taking it down still works", async () => {
    const { setFormat, push, isPublished } = await import("@utopia/sync/publish"), sent: string[] = [];
    const net = (async (_: string, i?: RequestInit) => { sent.push(String(i?.body ?? i?.method)); return new Response("{}", { status: 200 }); }) as typeof fetch;
    library.setSync({ relay: "https://relay.example", code: "a-test-code-for-publishing-lists" });
    await setFormat("till", "rows", "page", true, net); expect(sent.join()).toContain(row); sent.length = 0;
    await close(); await expect(push("till", "rows", net)).rejects.toThrow(/closed on this device/); await expect(setFormat("till", "rows", "rss", true, net)).rejects.toThrow(/closed on this device/);
    expect(sent).toEqual([]); await setFormat("till", "rows", "page", false, net); expect(isPublished("till", "rows")).toBe(false); expect(sent.join()).not.toContain(row);
  });
  it("a request: Accept changes nothing and the request stays open", async () => {
    const { addRequest } = await import("../src/shell/sys/requests"), { ask: wish } = await import("@utopia/sync/requests"), s = await sys();
    addRequest(wish({ id: "r1", app: "till", record: "a", from: "Bo", at: 1, base: { title: row }, change: { title: "changed" } })); await close();
    await s.run("requests.accept", { id: "r1" }); expect(titles()).toEqual([row]); expect(JSON.stringify(s.state().requests)).toContain("r1");
  });
  it("going back to an earlier time shows and changes nothing of it; History lists nothing", async () => {
    const { pointAt, changesTo, restoreAll, moments } = await import("@utopia/device/restore"), s = await sys();
    library.save("till", { n: 0, rows: [{ title: row, id: "a" }] }); library.keep("till", "Before a test"); library.save("till", { n: 0, rows: [{ title: "newer", id: "a" }] }); const at = moments().at(-1)!, before = pointAt(at);
    expect(JSON.stringify(changesTo(before))).toContain(row); await close();
    expect(JSON.stringify([pointAt(at), changesTo(before)])).not.toContain(row); restoreAll(before); expect(titles()).toEqual(["newer"]);
    expect((s.state({ id: "till" }).history as { kept: unknown[] }).kept).toEqual([]);
    const { command } = await import("../src/shell/commands"); expect((await command("restore_version", { app: "till" })).ok).toBe(false);
    expect(titles()).toEqual(["newer"]);
  });
});
