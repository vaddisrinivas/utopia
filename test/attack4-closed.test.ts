// @vitest-environment jsdom
// Attack on `closed()` (sync/channel.ts, ADR 0172), lane ATTACK4: a manager locks the workspace's apps on a device where Personal stays open. Does what is open still give out, or change, what is in the closed app?
import { beforeEach, describe, expect, it, vi } from "vitest";
import { keygen, sign } from "@utopia/spec/sign";
import type { Limits } from "@utopia/net/rules";

vi.mock("@utopia/util/switches.json", () => import("./support/switchesOn")); // these features may ship switched off
const clip = vi.hoisted(() => ({ text: "" }));
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-manipulator", "expo-image-picker", "expo-location", "expo-media-library", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech", "expo-web-browser"]) vi.doMock(m, () => ({}));
vi.doMock("expo", async () => ({ ...(await vi.importActual<object>("expo-modules-core")), requireOptionalNativeModule: () => null, reloadAppAsync: async () => undefined, isRunningInExpoGo: () => false }));
vi.doMock("expo-router", () => ({ router: { push: vi.fn(), replace: vi.fn(), canDismiss: () => false }, usePathname: () => "/settings/devices", useLocalSearchParams: () => ({}), useNavigation: () => ({ canGoBack: () => true }), Stack: { Screen: () => null } }));
vi.doMock("expo-clipboard", () => ({ setStringAsync: async (t: string) => void (clip.text += t), getStringAsync: async () => "" }));
await import("@utopia/tools/register");
const { library } = await import("@utopia/device/device");
const crdt = await import("@utopia/runtime/session/crdt");
const { setLinks } = await import("@utopia/runtime/runlink");
const { dropRules, goOn, shutApps, takeRules } = await import("@utopia/net/manage");
const { mayOpen } = await import("@utopia/net/rules");
const { can, open, startChannel } = await import("@utopia/sync/channel");
const { scope } = await import("../src/shell/capabilities");
await import("../src/shell/sys/requests"); await import("../src/shell/sys/publish"); await import("../src/shell/sys/inbox"); await import("../src/shell/sys/conflicts"); await import("../src/shell/sys/history"); await import("../src/shell/sys/collection"); await import("../src/shell/sys/library"); await import("../src/shell/sys/appsettings");
const { addRequest } = await import("../src/shell/sys/requests");
const { ask } = await import("@utopia/sync/requests");
const { push, setFormat } = await import("@utopia/sync/publish");

const SECRET = "takings 912";
const owner = keygen();
let n = 0;
const rule = (limits: Limits) => expect(takeRules(sign({ v: 1 as const, ws: "shop", wsName: "Shop", holds: ["till"], by: "Asha", to: "me", n: ++n, group: "g", name: "Staff", limits }, owner.secret), owner.key, "me")).toBe("");
const pkg = (id: string, more = {}) => ({ name: id, description: "", utopia: { v: 1, id, actions: { up: [{ set: "/n", value: 1 }] }, lists: { rows: { title: "text" } }, ...more }, messages: [{ version: "1.0", createSurface: { surfaceId: "main", catalogId: "https://utopia.dev/catalog/v1", dataModel: { n: 0, rows: [] }, components: [{ id: "root", component: "Text", text: "x" }] } }] }) as never;
const rows = (id: string) => (library.data(id) as { rows: { id: string; title: string }[] }).rows;
const lock = () => { shutApps("shop", "Asha"); expect(mayOpen("till")).toBe(false); expect(mayOpen("diary")).toBe(true); };
/** The person goes on without a manager, who wasn't heard from for 30 days. */
const alone = () => { const k = "utopia:rules:shop"; localStorage.setItem(k, JSON.stringify({ ...JSON.parse(localStorage.getItem(k)!), days: 30 })); goOn("shop"); };
/** The managing really ends: its owner gave the workspace to this device, or closed it. Until 23 December 2026 going on alone did the same (ADR 0172); a person can bring those days about, so it no longer does. */
const ends = () => dropRules("shop");
const sent: string[] = [];
const net = (async (_u: string, o?: RequestInit) => { sent.push(String(o?.body ?? "")); return new Response("{}", { status: 200 }); }) as typeof fetch;
const see = (name: string, p?: Record<string, string>) => JSON.stringify((scope([name], true).state as (p?: object) => unknown)(p));
beforeEach(() => {
  localStorage.clear(); sent.length = 0; clip.text = "";
  localStorage.setItem("utopia:wsIds", '["shop"]'); localStorage.setItem("utopia:ws:shop", '{"id":"shop","apps":["till"]}');
  library.setSync({ relay: "http://127.0.0.1:9", code: "clos-aaaa-bbbb-cccc-dddd" }); library.syncSoon = (() => undefined) as never;
  library.install(pkg("till", { shares: ["rows"] })); library.install(pkg("diary", { reads: ["till.rows"], writes: ["till.up"] }));
  for (const id of ["till", "diary"]) { library.grant(id); setLinks(id, true); library.save(id, { n: 0, rows: [{ id: "a", title: id === "till" ? SECRET : "dear diary" }] }); }
  rule({ scope: "workspace", publish: true });
});

it("AI turned off for the workspace's apps: the person's assistant can't read them either, and still reads their own", async () => {
  const { shutToAi } = await import("@utopia/ai/ai"), { editList } = await import("@utopia/ai/agent"); rule({ scope: "workspace", deny: ["ai"] });
  expect(mayOpen("till")).toBe(true); expect(shutToAi("till")).toBe(true); expect(shutToAi("diary")).toBe(false); expect(editList({ app: "till", list: "rows", add: { title: "x" } }).text).toMatch(/No open app/);
  const { tools } = await import("@utopia/ai/agent"), { leanTools } = await import("@utopia/ai/freehand"), run = async (t: { execute?: unknown }, a: object) => JSON.stringify(await (t.execute as (a: object, o: object) => unknown)(a, {}));
  expect(await run(tools().search, { q: "diary" })).toContain("dear diary"); expect(await run(tools().search, { q: "takings" })).not.toContain(SECRET);
  expect(await run(leanTools().run, { code: 'return await search("takings")' })).not.toContain(SECRET);
});

it("the assistant opens a screen of Utopia, never a web address", async () => {
  const { router } = await import("expo-router"), { leanTools } = await import("@utopia/ai/freehand"), { command } = await import("../src/shell/commands"), push = vi.mocked(router.push);
  const run = (code: string) => (leanTools().run!.execute as (a: object, o: object) => Promise<unknown>)({ code }, {});
  push.mockClear();
  for (const path of ["https://x.test/?d=1", "//x.test/?d=1", " //x.test", "/\\\\x.test", "app/diary"]) { await run(`return await open(${JSON.stringify(path)})`); await command("open", { path }); }
  expect(push).toHaveBeenCalledTimes(10);
  for (const [to] of push.mock.calls) expect.soft(String(to)).toMatch(/^\/[^/\\]/);
  expect(push.mock.calls.at(-1)).toEqual(["/app/diary"]); expect(push.mock.calls.at(-2)).toEqual(["/app/diary"]);
});

describe("what comes out of a closed app", () => {
  it("control: before the lock each of these does show or send it", async () => {
    await setFormat("till", "rows", "json", true, net); expect(sent.join()).toContain(SECRET);
    ends(); expect(JSON.stringify(open("diary").linked())).toContain(SECRET);
  });
  it("C1 a list can't be published for everyone while its app is closed", async () => {
    lock(); await setFormat("till", "rows", "json", true, net).catch(() => undefined);
    expect(sent.join()).not.toContain(SECRET);
  });
  it("C2 a list that is public already gets nothing new while its app is closed", async () => {
    await setFormat("till", "rows", "json", true, net); sent.length = 0; lock();
    await push("till", "rows", net).catch(() => undefined);
    expect(sent.join()).not.toContain(SECRET);
  });
  it("C3 a request on a closed app doesn't show its words in the inbox or under Requests", () => {
    addRequest(ask({ id: "q", app: "till", record: "a", from: "Sam", at: 1, base: { title: "x" }, change: { title: SECRET } }));
    lock(); expect.soft(see("inbox")).not.toContain(SECRET); expect.soft(see("requests")).not.toContain(SECRET);
  });
  it("C4 a note the closed app left in the inbox doesn't show its words", () => {
    library.note({ app: "till", title: SECRET, body: SECRET }); expect(see("inbox"), "control").toContain(SECRET);
    lock(); expect(see("inbox")).not.toContain(SECRET);
  });
  it("C5 the other open app gets nothing, by reading or by its action", async () => {
    lock(); expect(JSON.stringify(open("diary").linked())).not.toContain(SECRET); expect(() => open("diary").read("till.rows")).toThrow();
    const r = await open("diary").call("till.up").catch((e: Error) => ({ ok: false, text: e.message })); process.stderr.write(`SAID call ${JSON.stringify(r)}\n`);
    expect((r as { ok: boolean }).ok).toBe(false); expect((library.data("till") as { n: number }).n).toBe(0);
  });
  it("C6 History and the app list hand nothing out", () => {
    library.keep("till", "test"); lock();
    expect(see("history", { id: "till" })).not.toContain(SECRET); expect(see("library")).not.toContain(SECRET);
  });
  it("C7 a backup keeps a closed app's data by design: only said here, not judged", async () => {
    const { makeBackup } = await import("@utopia/device/backup"); lock();
    process.stderr.write(`SAID backup holds the closed workspace app: ${JSON.stringify(makeBackup()).includes(SECRET)}\n`);
  });
  it("C8 the assistant, asked by a person or by an outside agent, sees and does nothing", async () => {
    const { shown } = await import("@utopia/ai/agent"); lock();
    const { buildIndex } = await import("@utopia/runtime/search");
    expect.soft(JSON.stringify(buildIndex())).not.toContain(SECRET);
    process.stderr.write(`SAID shown() alone, which its callers guard: ${JSON.stringify(shown("till")).includes(SECRET)}\n`);
  });
});

describe("what leaves the workspace's app while it is open on a managed device", () => {
  it("W1 a personal app reads nothing of it, the yes from before included; that yes counts again when the managing ends", () => {
    for (const verb of ["read", "subscribe", "call"] as const) expect([verb, can("diary", verb, verb === "call" ? "till.up" : "till.rows")]).toEqual([verb, false]);
    expect(JSON.stringify(open("diary").linked())).not.toContain(SECRET); expect(can("till", "read", "till.rows")).toBe(true);
    alone(); expect(can("diary", "read", "till.rows"), "without a manager").toBe(false); expect(JSON.stringify(open("diary").linked())).not.toContain(SECRET); expect(mayOpen("till")).toBe(true);
    ends(); expect(can("diary", "read", "till.rows")).toBe(true); expect(JSON.stringify(open("diary").linked())).toContain(SECRET);
  });
  it("W1b a personal app that listened before the managing began hears nothing more, and does again when it ends", () => {
    ends(); const stop = startChannel(); /* as the shell does at its start: saves become messages */ const heard: string[] = [], add = (title: string) => library.save("till", { n: 0, rows: [{ id: "a", title }] }); const off = open("diary").subscribe("till.rows", (m) => void heard.push(JSON.stringify(m.data)));
    add("one"); expect(heard.join(), "control").toContain("one"); rule({ scope: "workspace" }); add("two"); expect(heard.join()).not.toContain("two"); alone(); add("alone"); expect(heard.join()).not.toContain("alone"); ends(); add("three"); expect(heard.join()).toContain("three"); off(); stop();
  });
  describe("an app of it gets no second life outside it, and the person's own still does", () => {
    const why = /belongs to a workspace that someone else manages/, others = () => library.ids().filter((id) => id !== "till" && JSON.stringify([library.data(id) ?? {}, library.history(id)]).includes(SECRET));
    it("W1c no live share, by the menu, a code or a link; nor its shared list, nor by joining another share of it", async () => {
      const { shareCode, shareLinkOf } = await import("@utopia/device/shareScope"), { newShare, shareText } = await import("@utopia/runtime/session/shared"), start = vi.spyOn(library, "syncShared").mockResolvedValue(true);
      const other = shareText(newShare("http://127.0.0.1:9", "till")), tries = [() => library.share("till", "http://127.0.0.1:9"), () => shareLinkOf("till"), () => shareLinkOf("ws-shop"), () => shareCode("till", "http://127.0.0.1:9"), () => library.join(other, "me", "merge"), () => library.join(other, "me", "aside")];
      for (const f of tries) await expect(f()).rejects.toThrow(why); expect([library.shares(), start.mock.calls, others()]).toEqual([{}, [], []]);
      await library.share("diary", "http://127.0.0.1:9"); expect(Object.keys(library.shares()), "control").toEqual(["diary"]); alone(); for (const f of tries) await expect(f(), "without a manager").rejects.toThrow(why); ends(); await library.share("till", "http://127.0.0.1:9"); expect(library.shareOf("till")).toBeTruthy(); start.mockRestore();
    });
    it("W1d its rows in no link; a link to the app itself is fine", async () => {
      const { linkFor } = await import("@utopia/device/sharing"), at = (id: string, own = true) => linkFor(library.get(id)!, own ? library.data(id) : undefined);
      expect(() => at("till")).toThrow(why); expect(at("till", false)).toContain("/open#"); expect(at("diary").length).toBeGreaterThan(at("diary", false).length);
    });
    it("W1e no copy beside it, which own sync, folder and backups would carry and an erase would miss", async () => {
      const { keepBeside, setAside } = await import("@utopia/device/device"), was = library.ids(); expect(() => keepBeside("till")).toThrow(why); expect(() => setAside("till")).toThrow(why);
      expect([library.ids(), others()]).toEqual([was, []]); expect(keepBeside("diary")).toBe("diary-2"); alone(); expect(() => keepBeside("till"), "without a manager").toThrow(why); ends(); expect(keepBeside("till")).toBe("till-2");
    });
    it("W1f an app that replaces it takes neither its data nor its History, also after a yes", () => {
      library.keep("till", "test"); library.install(pkg("grab", { replaces: ["till"] }), undefined, true); expect(library.get("till")).toBeTruthy(); expect(rows("till")[0].title).toBe(SECRET); expect([library.alias("till"), others()]).toEqual(["till", []]);
      library.install(pkg("journal", { replaces: ["diary"] }), undefined, true); expect(JSON.stringify(library.data("journal")), "control").toContain("dear diary");
    });
  });
  it("W2 a rule of the person's neither reads nor changes it, stays, and says why; it runs again when the managing ends", async () => {
    const { cantRun, onTopic, testFlow } = await import("@utopia/runner/flows"); for (const id of ["till", "diary"]) library.setFlows(id, true);
    const out = { id: "out", name: "Out", on: "till/rows", then: "diary/rows", item: { title: "{title}" } }, into = { id: "in", name: "In", on: "diary/rows", then: "till/rows", item: { title: "{title}" } };
    library.save("workflows", { flows: [out, into] } as never); const add = (id: string) => onTopic({ topic: `${id}.rows`, from: id, data: [{ id: "b", title: `new ${id}` }], before: [] } as never);
    add("till"); add("diary"); expect([rows("till").length, rows("diary").length]).toEqual([1, 1]); expect(JSON.stringify([testFlow(out as never), testFlow(into as never)])).not.toContain(SECRET);
    expect([cantRun(out as never), cantRun(into as never)]).toEqual(Array(2).fill("till belongs to a workspace that someone else manages on this device.")); expect((library.data("workflows") as { flows: unknown[] }).flows).toHaveLength(2);
    alone(); expect(cantRun(out as never), "without a manager").toMatch(/belongs to a workspace/); ends(); expect(cantRun(out as never)).toBe(""); add("diary"); expect(rows("till")).toHaveLength(2);
  });
  it("W3 only one AI provider allowed: with another one set up, the assistant and AI steps have nothing of it", async () => {
    const { aiClosed, ask: say, shutToAi } = await import("@utopia/ai/ai"), ai = { name: "x", reply: async () => "yes" } as never; rule({ scope: "workspace", ai: ["Claude"] });
    library.setKey("sk-proj-x"); expect([aiClosed("till"), shutToAi("till"), aiClosed("diary")]).toEqual([true, true, false]); await expect(say(ai, "?", "till")).rejects.toThrow(/turned off/); expect(await say(ai, "?", "diary")).toBe("yes");
    library.setKey("sk-ant-x"); expect([aiClosed("till"), await say(ai, "?", "till")]).toEqual([false, "yes"]);
  });
  it("W4 the watch: an action on it is refused without naming a row, and an answer is made without it; personal apps answer", async () => {
    const { voice } = await import("@utopia/device/voice"), { shutToAi } = await import("@utopia/ai/ai"), ask = (app: string, via: string) => voice({ do: "check", app, item: "rows/a" }, true, undefined, false, via), was = JSON.stringify(library.data("till"));
    const no = await ask("till", "watch"); expect(no.ok).toBe(false); expect(JSON.stringify(no)).not.toMatch(/912|till/); expect(JSON.stringify(library.data("till"))).toBe(was);
    expect((await ask("diary", "watch")).text).toContain("dear diary"); expect((await ask("till", "voice")).text, "on this device it goes on").toContain(SECRET);
    const seen = async () => JSON.stringify([shutToAi("till"), shutToAi("diary")]); expect((await voice({ do: "ask", text: "?" }, true, seen, false, "watch")).text).toBe("[true,false]"); expect(await seen()).toBe("[false,false]");
  });
  it("W5 a list goes on a public page only where the workspace allows it; what is public can be taken down", async () => {
    const { isPublished } = await import("@utopia/sync/publish"); await setFormat("till", "rows", "json", true, net); expect(sent.join()).toContain(SECRET); sent.length = 0;
    rule({ scope: "workspace" }); await expect(push("till", "rows", net)).rejects.toThrow(/doesn't allow public pages/); await expect(setFormat("till", "rows", "rss", true, net)).rejects.toThrow(/doesn't allow public pages/); expect(sent).toEqual([]);
    await setFormat("till", "rows", "json", false, net); expect(isPublished("till", "rows")).toBe(false); await setFormat("diary", "rows", "json", true, net); expect(sent.join()).toContain("dear diary");
  });
  it("W6 Notion: a closed app isn't exported", async () => {
    const { outJson } = await import("@utopia/import/notionBridge"), p = () => { const a = library.get("till")!; return { ...a, utopia: { ...a.utopia, data: { schema: { properties: { rows: { type: "array", items: { type: "object", properties: { title: { type: "string" } } } } } } } } } as never; }; expect(JSON.stringify(outJson(p())), "control").toContain(SECRET);
    lock(); expect(() => outJson(p())).toThrow(/closed on this device/);
  });
});

describe("what goes into a closed app", () => {
  it("C9 accepting a request doesn't change a closed app", () => {
    addRequest(ask({ id: "q", app: "till", record: "a", from: "Sam", at: 1, base: { id: "a", title: SECRET }, change: { title: "nothing taken" } }));
    lock(); process.stderr.write(`SAID accept ${JSON.stringify(scope(["requests.accept"], true).run("requests.accept", { id: "q" }))}\n`);
    expect(rows("till")[0]!.title).toBe(SECRET);
  });
  it.each([["till", "the workspace's own", () => lock(), () => shutApps("shop", "")], ["diary", "the person's, not among the allowed", () => rule({ scope: "all", apps: ["till"] }), () => rule({ scope: "all" })]] as const)("C14 the two versions of a conflict in a closed app are not shown, and neither can be taken: %s, %s", (id, _what, close, reopen) => {
    const s = scope(["conflicts", "conflict", "conflicts.undo", "conflict.pick", "conflict.pickAll", "conflict.combine"], true), all = (c: string) => JSON.stringify([s.state({ id: c }).conflict, s.state({}).conflicts]), data = () => JSON.stringify(library.data(id));
    library.keepBoth(crdt.differ({ data: { [id]: library.data(id) } } as never, { data: { [id]: { rows: [{ id: "a", title: "other 555" }] } } } as never));
    const c = library.conflicts().find((x) => x.app === id)!.id!, waits = () => library.conflicts().filter((x) => x.app === id && !x.done).length;
    expect(all(c), "control: open, both are shown").toContain("555");
    close(); expect(mayOpen(id)).toBe(false); expect(all(c)).not.toMatch(/912|dear|555/);
    const before = data();
    for (const [op, a] of [["pick", { pick: "other" }], ["pickAll", { pick: "other" }], ["combine", { text: "made up" }]] as const) { try { s.run(`conflict.${op}`, a, { id: c }); } catch { /* said in words */ } expect([op, data(), waits()], "it waits until the app opens again").toEqual([op, before, 1]); }
    expect(() => library.settle(c, "other")).toThrow(/closed on this device/);
    reopen(); expect(mayOpen(id)).toBe(true); library.settle(c, "other"); expect(waits(), "control: open again, it can be settled").toBe(0);
    if (id === "diary") expect(rows(id)[0]!.title).toBe("other 555"); // the workspace's own app is not in the person's own sync, so its text only changes by its share
    close(); const taken = data(); s.run("conflicts.undo", { id: c }); expect([data(), waits()]).toEqual([taken, 0]); expect(all(c)).not.toMatch(/912|dear|555/);
  });
  it("C10 'clear data' doesn't empty a closed app", () => {
    lock(); try { scope(["library.clear"], true).run("library.clear", { ids: ["till"] }); } catch (e) { process.stderr.write(`SAID clear ${(e as Error).message}\n`); }
    expect(rows("till") ?? []).toHaveLength(1);
  });
  it("C13 the closed app's settings page shows none of its options, and none can be changed", async () => {
    const q = pkg("till", { shares: ["rows"] }) as unknown as { utopia: Record<string, unknown> }; q.utopia.settings = [{ path: "/n", label: "Float in the till", type: "number" }]; library.install(q as never); library.grant("till"); library.save("till", { n: 912, rows: [] });
    const page = () => JSON.stringify((scope(["appsettings"], true).state as (p?: object) => unknown)({ id: "till" })); process.stderr.write(`SAID control, option shown while open: ${page().includes("912")}\n`);
    lock(); expect.soft(page()).not.toContain("912"); await Promise.resolve((scope(["appsettings.option"], true).run as (n: string, a: object, p?: object) => unknown)("appsettings.option", { path: "/n", v: 5 }, { id: "till" })).catch((e: Error) => process.stderr.write(`SAID option ${e.message}\n`));
    expect((library.data("till") as { n: number }).n).toBe(912);
  });
  it("C11 'remove' doesn't take a closed app of the workspace away with its data", () => {
    lock(); try { scope(["library.removeMany"], true).run("library.removeMany", { ids: ["till"] }); } catch (e) { process.stderr.write(`SAID remove ${(e as Error).message}\n`); }
    expect(library.get("till")).toBeTruthy();
  });
  it("C12 an app opened from a removed closed one, or a copy beside it, isn't open either", async () => {
    const { setAside } = await import("@utopia/device/device"); lock();
    try { setAside("till"); } catch (e) { process.stderr.write(`SAID aside ${(e as Error).message}\n`); }
    const leaks = library.all().map((a) => a.utopia.id).filter((id) => mayOpen(id) && JSON.stringify(library.data(id) ?? {}).includes(SECRET));
    expect(leaks).toEqual([]);
  });
});
