// @vitest-environment jsdom
// An edit's data version on its real way in: Create's Install, then /open's Replace. The AI's answer and the pasted reply are stand-ins.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CATALOG_ID, ownData, type UtopiaPackage } from "@utopia/runtime/package";
import { parseV1 } from "./support/v1";
import { fresh } from "./dataloss/env";

const h = vi.hoisted(() => ({ next: undefined as unknown, push: vi.fn(), replace: vi.fn() }));
// after ./dataloss/env, which puts in a router that does nothing (a vi.mock would come before it and lose)
vi.doMock("expo-router", () => ({ router: { push: h.push, replace: h.replace, back: vi.fn() } }));
vi.doMock("expo-clipboard", () => ({ setStringAsync: async () => undefined }));
vi.mock("expo-linking", () => ({ getInitialURL: async () => "", addEventListener: () => ({ remove: () => undefined }) }));
vi.mock("../src/shell/sys/nav", () => ({ getAndOpen: async () => undefined, have: async () => undefined }));
vi.mock("@utopia/ai/ai", async (real) => ({ ...(await real<object>()), generate: async (_ai: unknown, _asked: string, draft: unknown) => (typeof h.next === "function" ? h.next(draft) : h.next), onDevice: async () => "" }));
vi.mock("@utopia/ai/selfcheck", () => ({ probeNotes: async () => [] }));
vi.mock("@utopia/runtime/bundled", () => ({ PRESET_BASE: {}, catalog: async () => [], startersNow: () => [] }));
vi.mock("@utopia/runtime/toolhost", async (real) => ({ ...(await real<object>()), toolApps: () => [] }));
vi.mock("@utopia/runtime/toolload", () => ({ catalogDenied: async () => new Set() }));
vi.mock("../src/shell/create/reply", () => ({ parseReply: () => ({ pkg: h.next, errors: [], warnings: [] }), promptText: () => "", fixRequest: () => "" }));

const { library } = await import("@utopia/device/device");
const { undoEdit } = await import("@utopia/ai/aiedit");
const { AppRuntime } = await import("@utopia/runtime/runtime");
await import("../src/shell/sys/create");
await import("../src/shell/sys/open");
const { scope } = await import("../src/shell/capabilities");
library.syncSoon = (() => undefined) as never;
library.ai = (() => ({ name: "Claude" })) as never;

const ID = "groceries", NOFIT = /don't fit together/;
const create = scope(["create", "create.send", "create.chatbot", "create.check", "create.install"], true), open = scope(["open", "open.choose"], true);
const rename = [{ each: { "@path": "/items" }, do: [{ set: "/items/${/$event/index}/name", to: { "@path": "/$event/item/title" } }, { remove: "/items/${/$event/index}/title" }] }];
const app = (dataVersion: number, migrations?: object, description = "edited"): UtopiaPackage => parseV1({
  name: "Groceries", description, utopia: { v: 1, id: ID, ...(dataVersion && { dataVersion }), ...(migrations && { migrations }) },
  messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: CATALOG_ID, dataModel: { items: [] }, components: [{ id: "root", component: "Text", text: "Groceries" }] } }],
});
const old = (v: number) => ({ items: [{ id: "a", title: "Milk" }], $version: v }), now = (v: number) => ({ items: [{ id: "a", name: "Milk" }], $version: v });
/** The app here, as it was edited before; `data` as that store has it. */
const here = (pkg: UtopiaPackage, data: object) => { library.install(pkg); localStorage.setItem(`utopia:data:${ID}`, JSON.stringify(data)); };
/** The person asks for a change (or pastes a chatbot's answer), taps Install, and picks Replace where asked. */
async function edit(next: UtopiaPackage | ((draft: UtopiaPackage) => UtopiaPackage), pasted = false, goOn = false) {
  h.next = next;
  if (!goOn) { create.reset({ base: ID }); await create.warm(); }
  if (pasted) { await create.run("create.chatbot", { on: true }); await create.run("create.check", { reply: "r" }); } else await create.run("create.send", { text: "rename the field" });
  h.push.mockClear();
  await create.run("create.install");
  const to = h.push.mock.calls.at(-1)?.[0] as { pathname: string; params: { k: string } } | undefined;
  expect(to?.pathname).toBe("/open"); // else nothing below means anything
  open.reset({ k: to!.params.k });
  await open.warm();
  await open.run("open.choose", { how: "replace" });
}
const items = () => new AppRuntime(library.get(ID)!, library.data(ID), {}).data.items;
/** The app is opened, and its first save lands. */
const opened = () => library.save(ID, ownData(AppRuntime.values(library.get(ID)!, library.data(ID))));
const error = () => JSON.stringify((open.state().open as { error?: unknown }).error ?? []);

beforeEach(() => { fresh(); h.push.mockClear(); h.replace.mockClear(); });

describe("an edit made in Create", () => {
  it.each([1, 3])("first number %s, over data at 3 in an app without one: it goes in, its steps run once, and it isn't shut", async (n) => {
    here(app(0, undefined, "before"), old(3));
    await edit(app(n, { [n]: rename }));
    expect(library.get(ID)).toMatchObject({ description: "edited", utopia: { dataVersion: 4, migrations: { 4: rename } } });
    expect(library.readOnly(ID)).toBeUndefined();
    expect(items()).toEqual([{ id: "a", name: "Milk" }]);
  });
  it("brings the lost number back with the app's old steps: they don't run again", async () => {
    here(app(3, { 3: rename }, "before"), now(3));
    library.keep(ID, "Before an update");
    library.install(app(0, undefined, "lost"), "");
    await edit(app(3, { 3: rename }));
    expect(library.get(ID)).toMatchObject({ description: "edited", utopia: { dataVersion: 3 } });
    expect(items()).toEqual([{ id: "a", name: "Milk" }]);
  });
  it.each([false, true])("forgets the number (pasted: %s): it goes in on the same app, with the number and steps it had", async (pasted) => {
    here(app(2, { 2: rename }, "before"), now(2));
    await edit(app(0), pasted);
    expect(library.get(ID)).toMatchObject({ description: "edited", utopia: { dataVersion: 2, migrations: { 2: rename } } });
    expect([library.get(`${ID}-2`), library.readOnly(ID), items()]).toEqual([null, undefined, [{ id: "a", name: "Milk" }]]);
  });
  it("undone and made again: its step runs again", async () => {
    here(app(0, undefined, "before"), old(3));
    for (const again of [false, true]) {
      if (again) { expect(undoEdit(ID)).toBe(true); expect(library.data(ID)).toEqual(old(3)); }
      await edit(app(1, { 1: rename }));
      expect(library.get(ID)!.utopia).toMatchObject({ dataVersion: 4, migrations: { 4: rename } });
      opened();
      expect(library.data(ID)).toMatchObject(now(4));
    }
  });
  it("a second change from the same draft counts on from the first: both steps run, each once", async () => {
    here(app(0, undefined, "before"), old(3));
    await edit(app(1, { 1: rename }));
    opened();
    const more = [{ set: "/seen", to: true }];
    await edit((draft) => { const n = draft.utopia.dataVersion! + 1; return app(n, { ...draft.utopia.migrations, [n]: more }, "second"); }, false, true); // as the assistant does it: one up from the draft it is given
    expect(library.get(ID)).toMatchObject({ description: "second", utopia: { dataVersion: 5, migrations: { 4: rename, 5: more } } });
    opened();
    expect(library.data(ID)).toMatchObject({ ...now(5), seen: true });
  });
  it("raises a number the app has: as it came", async () => {
    here(app(1, undefined, "before"), old(1));
    await edit(app(2, { 2: rename }));
    expect(library.get(ID)!.utopia).toMatchObject({ dataVersion: 2, migrations: { 2: rename } });
    expect(items()).toEqual([{ id: "a", name: "Milk" }]);
  });
});

describe("a whole file pasted into Create", () => {
  it("with its old number and steps, known from History: it goes in as it is, and no step runs again", async () => {
    here(app(3, { 3: rename }, "before"), now(3));
    library.keep(ID, "Before an update");
    library.install(app(0, undefined, "lost"), "");
    await edit(app(3, { 3: rename }), true);
    expect(library.get(ID)!.utopia).toMatchObject({ dataVersion: 3, migrations: { 3: rename } });
    expect(items()).toEqual([{ id: "a", name: "Milk" }]);
  });
  it("with steps nobody here knows, at the data's own number: refused, as nothing tells whether they ran", async () => {
    here(app(0, undefined, "before"), now(3));
    await expect(edit(app(3, { 3: rename }), true)).rejects.toThrow(NOFIT);
    expect([library.get(ID)!.description, library.data(ID)]).toEqual(["before", now(3)]);
  });
  it("with a number below the data's: refused on /open, nothing changed", async () => {
    here(app(0, undefined, "before"), now(3));
    await edit(app(1), true);
    expect(error()).toMatch(NOFIT);
    expect([library.get(ID)!.description, library.data(ID)]).toEqual(["before", now(3)]);
    expect((open.state().open as { app: unknown[] }).app).toHaveLength(1); // the question is there again
    await open.run("open.choose", { how: "both" });
    expect([library.get(`${ID}-2`)?.description, library.get(ID)!.description]).toEqual(["edited", "before"]);
  });
  it("with a number below the app's: refused on /open, never given the app's number", async () => {
    here(app(2, { 2: rename }, "before"), now(2));
    await edit(app(1), true);
    expect(error()).toMatch(NOFIT);
    expect(library.get(ID)!.description).toBe("before");
  });
});
