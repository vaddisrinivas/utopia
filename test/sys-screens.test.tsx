// @vitest-environment jsdom
// Whole screens as system apps: /inbox, /history?id=…, /data (flows) and /find?q=…, run headless through their actions.
import { readFileSync } from "node:fs";
import { beforeEach, expect, it, vi } from "vitest";

for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech", "expo-crypto"]) vi.doMock(m, () => ({}));
vi.doMock("expo", () => ({ requireOptionalNativeModule: () => null }));
const router = { push: vi.fn(), replace: vi.fn(), back: vi.fn(), canDismiss: () => false };
vi.doMock("expo-router", () => ({ router }));
const { SYSTEM } = await import("../src/shell/sys");
const { common } = await import("../src/shell/sys/kit");
const { parsePackage } = await import("@utopia/runtime/package");
const { AppRuntime } = await import("@utopia/runtime/runtime");
const { library } = await import("@utopia/device/device");

type S = Record<string, never[] & Record<string, unknown>[]>;
/** A system app with route params, and a way to press its buttons. */
const open = (id: string, p: Record<string, string> = {}) => {
  const sys = SYSTEM[id], state = () => sys.state!(p) as S;
  const rt = new AppRuntime(parsePackage(sys.app, true), undefined, { sys: () => ({ ...common(), ...(sys.mount?.(p) ?? {}), [id]: state() as never }), native: async (k, a) => (sys.run ? sys.run(k.slice(4), (a ?? {}) as never, p) : sys.ops![k.split(".")[2]]((a ?? {}) as never, p)) });
  return { state, rt, act: (name: string, context = {}) => rt.onAction({ action: { name, context } } as never) };
};
const habits = () => parsePackage(JSON.parse(readFileSync("apps/habits.utopia.json", "utf8")));

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  library.install(habits());
  library.grant("habits");
});

it("inbox: lists notes with their app, opens the app, clears, and marks them seen", async () => {
  library.note({ app: "habits", title: "Stretch", body: "5 min" });
  const s = open("inbox");
  await SYSTEM.inbox.warm?.();
  expect(Number(localStorage.getItem("utopia:inboxSeen"))).toBeGreaterThan(0);
  expect(s.state().notes).toMatchObject([{ title: "Stretch", body: [{ text: "5 min" }], ago: "New · now", open: [{ app: "habits" }] }]);
  expect([s.state().any.length, s.state().empty.length]).toEqual([1, 0]);
  await s.act("open", { app: "habits" });
  expect(router.push).toHaveBeenCalledWith({ pathname: "/app/[id]", params: { id: "habits" } });
  await s.act("clear");
  expect([library.inbox(), s.state().empty.length]).toEqual([[], 1]);
});

it("history: shows what was kept and restores the data, then opens a fresh app screen", async () => {
  library.save("habits", { habits: [{ id: "a", name: "Run" }] });
  library.keep("habits", "Before a sync");
  library.save("habits", { habits: [] });
  const s = open("history", { id: "habits" }), [k] = s.state().kept as unknown as { at: number; why: string; sub: string; other: unknown[] }[];
  expect(k).toMatchObject({ why: "Before a sync", other: [] });
  expect(k.sub).toContain("habits: 1");
  await s.act("restore", { at: k.at, sub: k.sub });
  expect([library.data("habits")?.habits, s.rt.data.ask, s.rt.data.sub, router.replace.mock.calls]).toEqual([[], true, k.sub, []]); // one tap replaces nothing: it asks
  await s.act("cancel");
  expect([library.data("habits")?.habits, s.rt.data.ask]).toEqual([[], false]);
  await s.act("restore", { at: k.at, sub: k.sub });
  await s.act("confirm");
  expect(library.data("habits")?.habits).toEqual([{ id: "a", name: "Run" }]);
  expect(router.replace).toHaveBeenCalledWith({ pathname: "/app/[id]", params: { id: "habits" } });
  expect(open("history", { id: "nothing" }).state().kept).toHaveLength(0);
});

it("data: summarises workflows per app and opens its page; dry-runs a rule, and says nothing has run yet", async () => {
  const s = open("flows"), app = () => (s.state().apps as unknown as { id: string; workflows: string; label: string }[]).find((a) => a.id === "habits")!;
  expect(app()).toMatchObject({ workflows: "Workflows can't use it", name: habits().name }); // the button speaks what it shows
  library.setFlows("habits", true); // switched on the app's page (ADR 0029), seen here
  expect(app().workflows).toBe("Workflows can use it");
  await s.act("open", { id: "habits", section: "permissions" });
  expect(router.push).toHaveBeenCalledWith("/app/habits/settings?section=permissions");
  expect([s.state().noRules.length, s.state().noRuns.length, s.state().anyRuns.length]).toEqual([1, 1, 0]);
  library.save("workflows", { flows: [{ id: "r1", name: "Log runs", on: "habits/habits", then: "notify", text: "{name}" }] });
  await s.act("test", { id: "r1" });
  expect((s.state().rules as unknown as { name: string; tried: string }[])[0]).toMatchObject({ name: "Log runs" });
  expect((s.state().rules as unknown as { tried: string }[])[0].tried).not.toBe("");
});

it("data and app settings: an offline tool an app uses is never listed as an app", () => {
  const p = habits();
  library.install({ ...p, utopia: { ...p.utopia, id: "toolish", uses: ["data.filter", "habits/habits"] } });
  library.grant("toolish");
  const row = (open("flows").state().apps as unknown as { id: string; uses: { text: string }[] }[]).find((a) => a.id === "toolish")!;
  expect(row.uses).toEqual([{ text: `Reads from ${p.name}` }]);
  const page = JSON.stringify(open("appsettings", { id: "toolish" }).state().page);
  expect(page).toContain("toolish can use data.filter".replace("toolish", p.name));
  expect(page).not.toContain("undefined");
});

it("workspaces: a shared one offers no way to put apps in while that is switched off", async () => {
  const ws = await import("@utopia/device/workspace"), id = ws.create("Team"), state = () => open("workspaces").state();
  ws.open(id);
  const adds = () => (state().apps as unknown as { id: string; add: unknown[] }[]).find((a) => a.id === "habits")!.add.length;
  expect(adds()).toBe(1); // not shared: adding is the person's own business
  library.setShare(`ws-${id}`, { role: "owner", me: "a", key: "k", owner: "o", relay: "r", name: "Team" } as never);
  expect(adds()).toBe(0);
  library.setShare(`ws-${id}`, null);
  ws.open("personal");
});

it("notion: an export goes under the page ticked last, and a second tap while it runs adds nothing", async () => {
  const under: string[] = [], reply = (j: object) => ({ status: 200, headers: { get: () => null }, json: async () => j });
  const page = (id: string) => ({ object: "page", id, properties: { title: { type: "title", title: [{ plain_text: id }] } } });
  vi.stubGlobal("fetch", async (url: string, init: { body?: string }) => {
    const body = init.body ? JSON.parse(init.body) : {};
    if (url.endsWith("/pages") && body.parent?.page_id?.startsWith("tick")) under.push(body.parent.page_id);
    return reply(url.endsWith("/search") ? { results: [page("tick-old"), page("tick-new")], has_more: false } : { id: "made", results: [] });
  });
  library.install(parsePackage(JSON.parse(readFileSync("apps/notes.utopia.json", "utf8"))));
  library.save("notes", { pages: [{ id: "p1", title: "One", children: [] }] });
  const run = (op: string, a: object = {}) => SYSTEM.notion.ops![op](a as never, {}) as Promise<unknown>;
  await run("token", { token: "t" });
  await run("app", { id: "notes" });
  await run("pick", { id: "tick-old" });
  await run("pick", { id: "tick-new" });
  await Promise.all([run("toNotion"), run("toNotion")]);
  expect(under).toEqual(["tick-new"]);
  await run("forget");
  vi.unstubAllGlobals();
});

it("a refusal on Recently removed reads in the person's language", async () => {
  const { setLang } = await import("../src/shell/strings"), { loadWords } = await import("../src/shell/strings/tables"), { UserError } = await import("@utopia/util/say");
  await loadWords("es");
  setLang("es");
  const no = vi.spyOn(library, "untrash").mockImplementation(() => { throw new UserError("{name} is closed on this device", { name: "Habits" }); });
  expect(await SYSTEM.removed.ops!.restore({ at: 1 }, {})).toEqual([{ msg: "Habits está cerrada en este dispositivo" }]);
  no.mockRestore();
  setLang(null);
});

it("ai: undo asks once more when the app was changed after the assistant's change (AI-3)", async () => {
  const { audit } = await import("@utopia/runtime/safety"), names = () => (library.data("habits")!.habits as { name: string }[]).map((r) => r.name);
  library.save("habits", { habits: [{ id: "a", name: "Before" }] });
  library.keep("habits", "Before the assistant changed it");
  library.save("habits", { habits: [{ id: "a", name: "By the assistant" }] });
  audit({ who: "ai:assistant", cap: "habits.edit_list", ok: true, undo: { app: "habits", at: library.history("habits")[0].at } });
  library.save("habits", { habits: [{ id: "a", name: "By hand" }] });
  expect(await SYSTEM.ai.ops!.undo({}, {})).toMatch(/was changed after this/);
  expect(names()).toEqual(["By hand"]);
  expect(await SYSTEM.ai.ops!.undo({}, {})).toBe("Undone");
  expect(names()).toEqual(["Before"]);
});

it("find: a deleted item, or one of an app locked again, is not found (SHELL1-3)", async () => {
  const applock = await import("@utopia/runtime/shut"), found = async () => { SYSTEM.find.reset?.({}); await SYSTEM.find.ops!.type({ q: "Mornin runn" }, {}); return JSON.stringify(SYSTEM.find.state!({})).includes("Morning running"); };
  library.save("habits", { habits: [{ id: "a", name: "Morning running" }] });
  await SYSTEM.find.warm?.();
  expect(await found()).toBe(true); // misspelt: only the index finds it
  const shut = vi.spyOn(applock, "isPrivate").mockReturnValue(true);
  expect(await found()).toBe(false);
  shut.mockRestore();
  library.save("habits", { habits: [{ id: "b", name: "Read" }] });
  await SYSTEM.find.warm?.();
  expect(await found()).toBe(false);
});

it("find: the one box finds items inside apps as the query changes", async () => {
  library.save("habits", { habits: [{ id: "a", name: "Morning run" }, { id: "b", name: "Read" }] });
  await SYSTEM.find.warm?.();
  SYSTEM.find.reset?.({ q: "morn" });
  expect(JSON.stringify(open("find", { q: "morn" }).state().rows)).toContain("Morning run");
  SYSTEM.find.reset?.({ q: "zzzqqq" });
  expect(JSON.stringify(open("find", { q: "zzzqqq" }).state().rows)).not.toContain("Morning run");
});

it("find: the on-device index finds a misspelled word a plain scan can't (ADR 0066)", async () => {
  library.save("habits", { habits: [{ id: "a", name: "Morning run" }, { id: "b", name: "Read" }] });
  await SYSTEM.find.warm?.();
  SYSTEM.find.reset?.({ q: "mornnig" });
  expect(JSON.stringify(open("find", { q: "mornnig" }).state().rows)).not.toContain("Morning run");
  await SYSTEM.find.run!("find.type", { q: "mornnig" });
  expect(JSON.stringify(open("find", { q: "mornnig" }).state().rows)).toContain("Morning run");
});

it("connections: adds an MCP server through the screen, edits it, and removes it", async () => {
  const { act: wait, cleanup, fireEvent, render, screen } = await import("@testing-library/react");
  const { SysApp } = await import("../src/shell/sys");
  const { myServers } = await import("@utopia/runtime/connectors");
  const settle = () => wait(() => new Promise((r) => setTimeout(r, 30)));
  const press = async (name: string) => (fireEvent.click(screen.getByRole("button", { name })), settle());
  const type = async (label: string, value: string) => (fireEvent.change(screen.getByLabelText(label), { target: { value } }), settle());
  render(<SysApp id="connections" />);
  await settle();
  await press("Add MCP server");
  await press("Nango");
  expect(screen.getByText(/Your Nango secret key is the token/)).toBeTruthy();
  expect((screen.getByLabelText("MCP server address") as HTMLInputElement).value).toBe("https://api.nango.dev/mcp");
  await type("MCP server name", "Mine");
  await press("Header");
  await type("Header that takes your key", "x-api-key");
  await type("More headers", "a: b\nc: <fill me>");
  await press("Add server");
  expect(myServers()).toMatchObject([{ id: "mcp-mine", name: "Mine", base: "https://api.nango.dev/mcp", auth: { type: "header", name: "x-api-key" }, headers: { a: "b" }, browser: false }]);
  await press("Mine connection");
  await press("Edit");
  await type("MCP server name", "Yours");
  await press("Save");
  expect(myServers()).toMatchObject([{ id: "mcp-mine", name: "Yours", auth: { type: "header", name: "x-api-key" } }]);
  await press("Remove");
  expect(myServers()).toEqual([]);
  cleanup();
});

it("ai: the One tool switch flips the assistant's mode and opens under More", async () => {
  const s = open("ai");
  expect((s.state() as unknown as { lean: boolean }).lean).toBe(false);
  await s.act("lean");
  expect([library.lean(), (s.state() as unknown as { lean: boolean }).lean]).toEqual([true, true]);
  expect((SYSTEM.ai.app as { messages: { createSurface: { dataModel: { more: boolean } } }[] }).messages[0].createSurface.dataModel.more).toBe(true);
  await s.act("lean");
  expect(library.lean()).toBe(false);
});

it("ai: the assistant's limits are saved to the config, its trail is listed and the last change can be undone (ADR 0065)", async () => {
  const { readConfig } = await import("@utopia/runtime/appsettingsConfig");
  const { audit, auditLog } = await import("@utopia/runtime/safety");
  const s = open("ai");
  await s.rt.run([{ set: "/calls", to: "7" }, { set: "/cost", to: "3.5" }, { set: "/unatt", to: "notes.*, tasks.add" }], {});
  await s.act("agent");
  expect(readConfig("agent")).toEqual({ callsPerDay: 7, monthlyCost: 3.5, unattended: ["notes.*", "tasks.add"] });
  library.save("habits", { habits: [{ id: "a", name: "Run" }] });
  library.keep("habits", "Before the assistant");
  library.save("habits", { habits: [{ id: "a", name: "Run" }, { id: "b", name: "AI added" }] });
  audit({ who: "ai:x", cap: "habits.add", ok: true, undo: { app: "habits", at: library.history("habits")[0].at } });
  const st = s.state() as unknown as { audit: { text: string }[]; canUndo: unknown[] };
  expect(st.audit[0].text).toContain("habits.add");
  expect(st.canUndo).toHaveLength(1);
  await s.act("undo");
  expect(auditLog()[0].undo).toBeUndefined();
  expect(JSON.stringify(library.data("habits"))).not.toContain("AI added");
  expect((s.state() as unknown as { canUndo: unknown[] }).canUndo).toHaveLength(0);
});

it("game: an unknown id with no entry link says not found with a way home, not Opening… forever", () => {
  expect(open("game", { id: "no-such-game" }).state()).toMatchObject({ wait: [{ text: "Game not found." }], lost: [{}], entry: [] });
  expect(open("game", { id: "no-such-game", url: "https://x.test/g.json" }).state()).toMatchObject({ wait: [{ text: "Opening…" }], lost: [] });
});

it("sync now: with sync off it says so instead of a false success", async () => {
  const sys = SYSTEM.sync;
  expect(await sys.ops!.now({} as never)).not.toMatch(/Synced/);
});
