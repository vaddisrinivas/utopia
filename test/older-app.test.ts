// An app older than its data (a newer Utopia reshaped it on another device, or an older copy of the app came back) opens to be read: nothing writes old-form
// rows into the new form. The ways back (Undo, History, Reset data, an update) stay open.
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";
import { CATALOG_ID, ownData, type UtopiaPackage } from "@utopia/runtime/package";
import type { Snapshot } from "@utopia/sync/folder";
import { parseV1 } from "./support/v1";
import { fresh } from "./dataloss/env";
import { keygen, sign } from "@utopia/spec/sign";

const { library, raw } = await import("@utopia/device/device");
const { AppRuntime } = await import("@utopia/runtime/runtime");
const { tapes } = await import("@utopia/runtime/recording");
const { runHeadless } = await import("@utopia/runner/headless");
const { open: channel } = await import("@utopia/sync/channel");
const { asKept, noteKept } = await import("@utopia/runtime/startersKept");
const { apply: applyEdit, undoEdit, WHY } = await import("@utopia/ai/aiedit");
const { makeBackup, restoreBackup } = await import("@utopia/device/backup");
const { keepBeside, setAside } = await import("@utopia/device/device");
const { receive } = await import("@utopia/device/sharing");
const { io } = await import("@utopia/device/watchPost");
library.syncSoon = (() => undefined) as never;

const ID = "groceries", ONLY = /can only be read here.*update Utopia/i, NOFIT = /don't fit together/;
const app = (dataVersion: number): UtopiaPackage => parseV1({
  name: "Groceries", description: `form ${dataVersion}`,
  utopia: { v: 1, id: ID, dataVersion, ...(dataVersion > 1 && { migrations: { 2: [{ each: { "@path": "/items" }, do: [{ set: "/items/${/$event/index}/name", to: { "@path": "/$event/item/title" } }, { remove: "/items/${/$event/index}/title" }] }] } }), actions: {
    add: [{ add: "/items", item: { id: "new", title: "Tea" } }],
    flag: [{ set: "/dark", to: true }],
    look: [{ set: "/view/tab", to: "all" }],
  } },
  messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: CATALOG_ID, dataModel: { items: [], dark: false, view: { tab: "one" } }, components: [{ id: "root", component: "Text", text: "Groceries" }] } }],
});
const v1 = { items: [{ id: "a", title: "Milk" }], $version: 1 }, v2 = { items: [{ id: "a", name: "Milk" }, { id: "b", name: "Eggs" }], $version: 2 };
let toasts: string[];
/** As the open screen does it (src/shell/useApp.ts). */
const open = () => new AppRuntime(library.get(ID)!, library.data(ID), { save: (d: never) => void library.save(ID, d), toast: (m: string) => void toasts.push(m), refuse: () => library.readOnly(ID) } as never);
const settled = () => new Promise((ok) => setTimeout(ok, 0));
/** The gap: the app of form 1 is here, over data of form 2. */
const older = () => { library.install(app(2)); library.save(ID, v2); library.install(app(1)); library.grant(ID); };

beforeEach(() => { fresh(); tapes.clear(); toasts = []; });

describe("an app older than its data", () => {
  beforeEach(older);

  it("opens with the data as it is, and saves nothing by opening", async () => {
    const rt = open();
    await settled();
    expect((ownData(rt.data) as typeof v2).items).toEqual(v2.items);
    expect(raw(ID)).toEqual(v2);
    expect(library.readOnly(ID)).toMatch(ONLY); // the frame says it under the bar (sys/appframe.ts)
  });

  it.each(["add", "flag"])("its action %s changes nothing and says so, on screen and in the store", async (name) => {
    const rt = open(), before = JSON.stringify(ownData(rt.data));
    await settled();
    toasts = [];
    const r = await rt.call(name);
    expect(r.status).toBe("rejected");
    expect(toasts).toEqual([expect.stringMatching(ONLY)]);
    expect(JSON.stringify(ownData(rt.data))).toBe(before);
    expect(raw(ID)).toEqual(v2);
  });

  it("looking around still works: another tab, without a word and without a save", async () => {
    const rt = open();
    await settled();
    toasts = [];
    expect((await rt.call("look")).status).toBe("ok");
    expect((rt.data.view as { tab: string }).tab).toBe("all");
    expect(toasts).toEqual([]);
    expect(raw(ID)).toEqual(v2);
  });

  describe("a tap that reaches outside the app (microphone, camera, file window, notification, network, AI)", () => {
    /** A stand-in for everything outside: it only notes what was started. */
    const tap = async (ops: unknown[], actions: Record<string, unknown[]> = {}) => {
      const pkg = library.get(ID)!, started: string[] = [], outside = async (k: string) => (started.push(k), "recording");
      const rt = new AppRuntime({ ...pkg, utopia: { ...pkg.utopia, actions: actions as never } }, library.data(ID), { save: (d: never) => void library.save(ID, d), toast: (m: string) => void toasts.push(m), native: outside, ask: () => outside("ask") });
      await settled();
      toasts = [];
      const { status } = await rt.run(ops as never, {});
      expect(raw(ID)).toEqual(v2);
      return { started, status, data: rt.data as Record<string, any> };
    };
    const mic = { native: "record", into: "/draft/audio" }, row = { add: "/items", item: { name: "Tea" } };

    it.each<[string, unknown[], Record<string, unknown[]>?]>([
      ["the sound goes into the data", [{ native: "record", into: "/rec/audio" }]],
      ["a row is added after it", [mic, row]],
      ["a value is set before it", [{ set: "/dark", to: true }, mic]],
      ["a row is added if something came back", [{ native: "pickFile", into: "/draft/file" }, { if: { "@path": "/draft/file" }, then: [row] }]],
      ["it starts in a loop, the other way of an if writes", [{ each: [1, 2], do: [mic] }, { if: false, then: [], else: [{ toggle: "/dark" }] }]],
      ["another action it calls writes", [{ native: "notify", args: {} }, { call: "keep" }], { keep: [{ call: "deep" }], deep: [row, { call: "keep" }] }],
      ["the AI's answer goes into the data", [{ ask: "?", into: "/note" }]],
    ])("is refused before anything starts: %s", async (_, ops, actions) => {
      const r = await tap(ops, actions);
      expect(r.started).toEqual([]);
      expect(r.status).toBe("rejected");
      expect(toasts).toEqual([expect.stringMatching(ONLY)]);
    });

    it("recording into a draft stays allowed, once per tap", async () => {
      const r = await tap([mic, { set: "/ui/on", to: true }, { call: "look" }], { look: [{ set: "/view/tab", to: "all" }] });
      expect([r.started, r.status, r.data.draft.audio, toasts]).toEqual([["record"], "ok", "recording", []]);
    });

    /** A recorder that is on or off, as the real one: a tap turns it on, the next one (or `stop`) off. */
    const recorder = () => {
      const mic = { on: false, starts: 0, only: undefined as string | undefined };
      const native = async (_: string, a: unknown) => {
        if (mic.on || (a as { stop?: boolean } | undefined)?.stop) { const was = mic.on; mic.on = false; return was ? "file:///new.m4a" : undefined; }
        mic.starts++; mic.on = true;
        return "recording";
      };
      const rt = new AppRuntime(app(2), v2 as never, { native, refuse: () => mic.only, toast: (m) => void toasts.push(m) });
      return { mic, rt, data: () => rt.data as Record<string, { audio?: unknown } | undefined> };
    };
    it.each(["the same tap again", "another refused tap"])("a recording that was going when the app became read-only: %s turns the microphone off, and nothing new starts", async (which) => {
      const { mic, rt, data } = recorder(), record = [{ native: "record", into: "/rec/audio" }];
      await rt.run(record, {});
      expect(mic).toMatchObject({ on: true, starts: 1 });
      mic.only = "only read"; rt.relink();
      const r = await rt.run(which === "the same tap again" ? record : [{ native: "notify" }, { set: "/dark", to: true }], {});
      expect([r.status, mic.on, mic.starts, data().rec?.audio ?? null, tapes.size]).toEqual(["rejected", false, 1, null, 0]);
      expect(toasts).toContain("only read");
    });
    it("read-only from the start, into a draft: the second tap ends it and the draft has the sound", async () => {
      const { mic, rt, data } = recorder(), record = [{ native: "record", into: "/draft/audio" }];
      mic.only = "only read"; rt.relink();
      await rt.run(record, {}); await rt.run(record, {});
      expect([mic.on, mic.starts, data().draft?.audio]).toEqual([false, 1, "file:///new.m4a"]);
    });

    it("an app that isn't older than its data starts it as before", async () => {
      library.install(app(2));
      const pkg = library.get(ID)!, started: string[] = [];
      await new AppRuntime(pkg, library.data(ID), { native: async (k: string) => (started.push(k), "recording") }).run([mic, row] as never, {});
      expect(started).toEqual(["record"]);
    });
  });

  it("an embedded page can't write either", () => {
    const rt = open();
    expect(() => rt.write("/dark", true)).toThrow(ONLY);
    expect(raw(ID)).toEqual(v2);
  });

  it("nothing else writes: the library's doors, another app's channel, an action with no screen", async () => {
    expect(() => library.save(ID, { ...v2, items: [] })).toThrow(ONLY);
    expect(library.change(ID, () => ({ items: [] }))).toMatchObject({ ok: false, text: expect.stringMatching(ONLY) });
    expect(() => channel(ID).save({ ...v2, items: [] } as never)).toThrow(ONLY);
    expect(await runHeadless(ID, "add")).toMatchObject({ ok: false, text: expect.stringMatching(ONLY) });
    expect(raw(ID)).toEqual(v2);
  });

  it("saving the same data again is no error (a sync's reload does it)", () => {
    expect(() => library.save(ID, v2)).not.toThrow();
  });

  it("what the watch sends waits: refused, not thrown, so the letters after it go on", () => {
    expect(io.save(ID, { ...v2, items: [] } as never)).toBe(false);
    expect(raw(ID)).toEqual(v2);
  });

  it("Keep mine as a copy: a second app with the data, which can be changed; this one stays", () => {
    const copy = keepBeside(ID);
    expect(copy).toBe(`${ID}-2`);
    expect(library.readOnly(copy)).toBeUndefined();
    expect(library.data(copy)).toEqual({ ...v2, $version: 1 });
    library.save(copy, { items: [], $version: 1 });
    expect([library.get(ID)!.utopia.dataVersion, raw(ID)]).toEqual([1, v2]);
    expect(library.trash()).toEqual([]);
  });

  it("set aside: the copy has the data and the texts in History, and the way back brings the first app back whole", () => {
    const was = library.get(ID), texts = library.history(ID).map((h) => h.data), back = setAside(ID), copy = `${ID}-2`;
    expect([library.get(ID), library.data(copy)]).toEqual([null, { ...v2, $version: 1 }]);
    expect(texts.length).toBeGreaterThan(0);
    for (const x of texts) expect(library.history(copy).map((h) => h.data)).toContainEqual(x);
    back();
    expect([library.get(ID), raw(ID), library.get(copy)]).toEqual([was, v2, null]);
  });
  it("a version put back in the copy stays in the copy: the first app keeps its file and data", () => {
    const was = library.get(ID), copy = keepBeside(ID), h = library.history(copy);
    expect(h.length).toBeGreaterThan(0);
    for (const x of h) expect([x.pkg.utopia.id, x.pkg.utopia.replaces]).toEqual([copy, undefined]);
    library.restore(copy, h.at(-1)!.at, true);
    expect([library.get(ID), raw(ID)]).toEqual([was, v2]);
    expect(library.get(copy)!.utopia.id).toBe(copy);
  });

  it("its data still goes into a copy to keep", () => {
    expect(library.snapshot().data?.[ID]).toEqual(v2);
  });

  it("Reset data stays possible, keeps the data in History, and the app writes again", () => {
    library.reset(ID);
    expect(library.history(ID)[0]).toMatchObject({ why: "Before Reset data", data: v2 });
    library.save(ID, v1);
    expect(library.data(ID)).toEqual(v1);
  });

  it("the update that knows the new form ends it", () => {
    library.install(app(2));
    expect(library.readOnly(ID)).toBeUndefined();
    library.save(ID, { ...v2, items: [] });
    expect(library.data(ID)).toEqual({ ...v2, items: [] });
  });
});

describe("Undo puts an app and its data back in one step", () => {
  const edited = () => { library.install(app(1)); library.save(ID, v1); library.keep(ID, WHY); library.install(app(2), ""); library.save(ID, v2); };

  it("an AI edit that raised the form is undone: the old app with its old data, and it writes", () => {
    edited();
    expect(undoEdit(ID)).toBe(true);
    expect([library.get(ID)!.utopia.dataVersion, library.data(ID)]).toEqual([1, v1]);
    library.save(ID, { ...v1, items: [] });
    expect(library.data(ID)).toEqual({ ...v1, items: [] });
  });

  it("and the undo is undone from History", () => {
    edited();
    undoEdit(ID);
    library.restore(ID, library.history(ID).find((h) => h.why === "Before a restore")!.at, true);
    expect([library.get(ID)!.utopia.dataVersion, library.data(ID)]).toEqual([2, v2]);
  });

  it("from the gap itself, an older version of the data can be brought back", () => {
    library.install(app(1)); library.save(ID, v1); library.keep(ID, "Edit"); older();
    library.restore(ID, library.history(ID).find((h) => h.why === "Edit")!.at);
    expect(library.data(ID)).toEqual(v1);
    expect(library.readOnly(ID)).toBeUndefined();
  });

  it("cut between its two writes on the way forward: the newer app is there first, and trying again finishes", () => {
    edited();
    undoEdit(ID);
    const at = library.history(ID).find((h) => h.why === "Before a restore")!.at, set = localStorage.setItem;
    localStorage.setItem = (k: string, v: string) => { if (k === `utopia:data:${ID}`) throw new Error("power lost"); set(k, v); };
    try { expect(() => library.restore(ID, at, true)).toThrow(); } finally { localStorage.setItem = set; }
    expect([library.get(ID)!.utopia.dataVersion, library.readOnly(ID)]).toEqual([2, undefined]);
    library.restore(ID, at, true);
    expect([library.get(ID)!.utopia.dataVersion, library.data(ID)]).toEqual([2, v2]);
  });

  it.each([false, true])("the app's file is damaged: a kept version still comes back (with its file: %s)", (file) => {
    edited();
    const { at, data } = library.history(ID)[0];
    localStorage.setItem(`utopia:pkg:${ID}`, "{broken");
    expect(() => library.restore(ID, at, file)).not.toThrow();
    expect(raw(ID)).toEqual(data);
  });

  it("the store refuses the data: the app goes back too, never the old app over the new data", () => {
    edited();
    const at = library.history(ID).find((h) => h.why === WHY)!.at, set = localStorage.setItem;
    localStorage.setItem = (k: string, v: string) => { if (k === `utopia:data:${ID}`) throw new Error("full"); set(k, v); };
    try { expect(() => library.restore(ID, at, true)).toThrow(/Nothing was saved/); } finally { localStorage.setItem = set; }
    expect([library.get(ID)!.utopia.dataVersion, library.data(ID)]).toEqual([2, v2]);
  });
});

describe("a restore cut between its two writes", () => {
  it("leaves the newer app over the old data, which it brings up again; what was replaced is in History, and trying again finishes", () => {
    library.install(app(1)); library.save(ID, v1); library.keep(ID, WHY); library.install(app(2), ""); library.save(ID, v2);
    const at = library.history(ID).find((h) => h.why === WHY)!.at, set = localStorage.setItem;
    localStorage.setItem = (k: string, v: string) => { if (k === `utopia:pkg:${ID}`) throw new Error("power lost"); set(k, v); };
    try { expect(() => library.restore(ID, at, true)).toThrow(); } finally { localStorage.setItem = set; }
    expect([library.get(ID)!.utopia.dataVersion, library.data(ID)]).toEqual([2, v1]);
    open();
    expect(library.data(ID)).toMatchObject({ $version: 2, items: [{ id: "a", name: "Milk" }] });
    expect(library.history(ID).some((h) => JSON.stringify(h.data) === JSON.stringify(v2))).toBe(true);
    library.restore(ID, at, true);
    expect([library.get(ID)!.utopia.dataVersion, library.data(ID)]).toEqual([1, v1]);
  });
});

describe("a sync brought a newer form of the app that this Utopia refused", () => {
  const snap = (pkg: UtopiaPackage, data: object): Snapshot => ({ order: [ID], apps: { [ID]: pkg }, data: { [ID]: data }, grants: {} }) as unknown as Snapshot;
  const round = (s: Snapshot) => library.apply(s, false, true); // as a round of the person's own devices does
  const unknown = () => ({ ...app(2), messages: [] }) as UtopiaPackage; // stands for something this version can't check
  beforeEach(() => { library.install(app(1)); library.save(ID, v1); library.grant(ID); library.keep(ID, "Edit"); });

  it("the older app keeps its data and sends nothing more into the newer one's", async () => {
    round(snap(unknown(), v2));
    expect([library.get(ID)!.utopia.dataVersion, raw(ID)]).toEqual([1, v1]);
    expect(() => library.save(ID, { ...v1, items: [] })).toThrow(ONLY);
    expect(await runHeadless(ID, "add")).toMatchObject({ ok: false, text: expect.stringMatching(ONLY) });
    expect((await open().call("add")).status).toBe("rejected");
    expect(library.snapshot().data?.[ID]).toEqual(v1);
  });

  it("a round of a shared app, an Undo and a Merge don't end it", () => {
    round(snap(unknown(), v2));
    library.apply(library.snapshot(), true);
    expect(library.readOnly(ID), "a share's round").toMatch(ONLY);
    library.place(ID, 0);
    expect(library.readOnly(ID), "an Undo").toMatch(ONLY);
    restoreBackup(makeBackup(), "merge");
    expect(library.readOnly(ID), "a Merge").toMatch(ONLY);
  });

  it("there is a way on when the other device is gone: mine as a copy", () => {
    round(snap(unknown(), v2));
    const copy = keepBeside(ID);
    library.save(copy, { ...v1, items: [] });
    expect([library.data(copy), raw(ID)]).toEqual([{ ...v1, items: [] }, v1]);
  });

  it("nor by Reset data or History: both would reach the newer device", () => {
    round(snap(unknown(), v2));
    expect(() => library.reset(ID)).toThrow(ONLY);
    expect(() => library.restore(ID, library.history(ID)[0].at, true)).toThrow(ONLY);
    expect(raw(ID)).toEqual(v1);
  });

  it("refused because someone else signed it: read-only too, but never the advice to update Utopia", () => {
    const [one, two] = [keygen().secret, keygen().secret];
    library.install(sign(app(1), one) as UtopiaPackage);
    round(snap(sign(app(2), two) as UtopiaPackage, v2));
    expect(library.readOnly(ID)).toMatch(/can only be read here.*inbox says why/);
    expect(library.readOnly(ID)).not.toMatch(/update/i);
    expect(library.inbox().some((n) => /isn't from the publisher/.test(n.body ?? ""))).toBe(true);
    expect(() => library.save(ID, { ...v1, items: [] })).toThrow(/inbox says why/);
  });

  it("it ends when the app is taken", () => {
    round(snap(unknown(), v2));
    round(snap(app(2), v2));
    expect(library.readOnly(ID)).toBeUndefined();
    library.save(ID, { ...v2, items: [] });
    expect(library.data(ID)).toEqual({ ...v2, items: [] });
  });

  it("it ends when the other device goes back to the form this one has", () => {
    round(snap(unknown(), v2));
    round(snap(app(1), v1));
    expect(library.readOnly(ID)).toBeUndefined();
  });

  it("a refused app in the same form, or one from other people, locks nothing", () => {
    round(snap({ ...app(1), messages: [] } as UtopiaPackage, v1));
    expect(library.readOnly(ID)).toBeUndefined();
    library.apply(snap(unknown(), v2), true);
    expect(library.readOnly(ID)).toBeUndefined();
  });
});

describe("nobody else can shut an app", () => {
  const high = { items: [], $version: 999 };
  beforeEach(() => { library.install(app(1)); library.save(ID, v1); library.grant(ID); });
  const same = () => { expect(library.readOnly(ID)).toBeUndefined(); expect([library.get(ID)!.utopia.dataVersion, library.data(ID)]).toEqual([1, v1]); };

  it("a member of a share who writes a high number: refused, mine stays", () => {
    library.apply({ ...library.snapshot(), data: { [ID]: high } } as never, true);
    same();
  });
  it("a member who sends an older file and leaves the data: refused; file and data back together: taken", () => {
    library.install(app(2)); library.save(ID, v2);
    library.apply({ ...library.snapshot(), apps: { [ID]: app(1) } } as never, true);
    expect([library.get(ID)!.utopia.dataVersion, library.readOnly(ID)]).toEqual([2, undefined]);
    library.apply({ ...library.snapshot(), apps: { [ID]: app(1) }, data: { [ID]: v1 } } as never, true);
    expect([library.get(ID)!.utopia.dataVersion, library.data(ID), library.readOnly(ID)]).toEqual([1, v1, undefined]);
  });
  it.each(["add", "replace"] as const)("a link or file whose data has a high number (%s)", (data) => {
    expect(() => receive({ pkg: app(1), data: high }, { data })).toThrow(NOFIT);
    same();
  });
  it("any save with a number above the app's", () => {
    expect(() => library.save(ID, high)).toThrow(NOFIT);
    same();
  });
  it("another app on the same id with a lower number: refused, Keep both is still there", () => {
    library.install(app(2)); library.save(ID, v2);
    const { dataVersion: _, ...utopia } = app(1).utopia, other = { ...app(1), name: "Other", utopia } as UtopiaPackage;
    expect(() => receive({ pkg: other }, { app: "replace" })).toThrow(NOFIT);
    expect(library.get(ID)!.name).toBe("Groceries");
    expect(receive({ pkg: other }, { app: "both" })).toBe(`${ID}-2`);
  });
  it("an assistant's edit that forgot the number keeps the one the app had, with its migrations", () => {
    library.install(app(2)); library.save(ID, v2);
    const { dataVersion: _, migrations: __, ...utopia } = app(2).utopia;
    applyEdit({ ...app(2), description: "edited", utopia } as UtopiaPackage, true);
    expect(library.get(ID)).toMatchObject({ description: "edited", utopia: { dataVersion: 2, migrations: app(2).utopia.migrations } });
    expect(library.readOnly(ID)).toBeUndefined();
  });
  it("an app that takes another's place leaves data that is too new for it where it is", () => {
    library.install(app(2)); library.save(ID, v2);
    library.install({ ...app(1), utopia: { ...app(1).utopia, id: "shopping", replaces: [ID] } } as UtopiaPackage, "", true);
    expect([library.data("shopping"), library.data(ID)]).toEqual([undefined, v2]);
  });
});

describe("an app without any number", () => { // up to 2.8.7 an assistant's edit could lose it, while its data kept one
  const plain = () => { const { dataVersion: _, migrations: __, ...utopia } = app(1).utopia; return { ...app(1), utopia } as UtopiaPackage; };
  const kept = { items: [{ id: "a", title: "Milk" }], $version: 3 };
  beforeEach(() => { library.install(plain()); localStorage.setItem(`utopia:data:${ID}`, JSON.stringify(kept)); library.grant(ID); }); // as that store has it

  it("goes on working over data that has one, and that data keeps it", async () => {
    expect(library.readOnly(ID)).toBeUndefined();
    const rt = open();
    expect((await rt.call("add")).status).toBe("ok");
    await settled();
    expect(toasts).toEqual([]);
    expect(library.data(ID)).toMatchObject({ items: [{ id: "a" }, { id: "new" }], $version: 3 });
  });
  it("comes in with its data from a link: new here, or over the same data", () => {
    expect(receive({ pkg: plain(), data: kept }, { data: "replace" })).toBe(ID);
    library.remove(ID);
    expect(receive({ pkg: plain(), data: kept }, { data: "add" })).toBe(ID);
    expect(library.data(ID)).toMatchObject({ $version: 3 });
  });
  it("gets its first number from an edit: counted on from its data's, so the edit's steps run", () => {
    const { migrations } = app(2).utopia, next = { ...plain(), utopia: { ...plain().utopia, dataVersion: 1, migrations: { 1: migrations![2] } } } as UtopiaPackage;
    applyEdit(next, true);
    expect(library.get(ID)!.utopia).toMatchObject({ dataVersion: 4, migrations: { 4: migrations![2] } });
    expect(library.readOnly(ID)).toBeUndefined();
    expect(open().data.items).toEqual([{ id: "a", name: "Milk" }]);
  });
  it("but nobody else raises the number: the app's first real one would find it too new", () => {
    const high = { ...kept, $version: 999 };
    library.apply({ ...library.snapshot(), data: { [ID]: high } } as never, true);
    expect(() => receive({ pkg: plain(), data: high }, { data: "replace" })).toThrow(NOFIT);
    expect(library.data(ID)).toEqual(kept);
  });
});

describe("the start's own copies (startersKept.ts)", () => {
  it("an app here with a higher data version stays, though this build never brought that copy", () => {
    library.install(app(2));
    expect(asKept([app(1)])[0].utopia.dataVersion).toBe(2);
  });
  it("a newer shipped copy still comes", () => {
    library.install(app(1)); noteKept([app(1)]); // brought here by the build before, and not edited since
    expect(asKept([app(2)])[0].utopia.dataVersion).toBe(2);
  });
});

it.each([ONLY, /can only be read here.*inbox says why/, NOFIT, /You get a second \{name\}/])("the sentence %s is there in all 14 other languages, with the app's name in it", (said) => {
  const dir = "src/shell/strings/words/", words = (l: string) => JSON.parse(readFileSync(`${dir}${l}.json`, "utf8"));
  const en = (words("en") as string[]).find((s) => said.test(s))!;
  expect(en).toContain("{name}");
  for (const l of ["ar", "de", "es", "fr", "hi", "id", "ja", "kn", "mr", "pt", "ru", "ta", "te", "zh"]) {
    expect(words(l)[en], l).toContain("{name}");
    expect(words(l)[en], l).not.toBe(en);
  }
});
