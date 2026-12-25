// @vitest-environment jsdom
// An open edit form while a shared app's round brings another person's changes: what this person typed stays theirs, and Save stores it.
import { act, renderHook } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { View } from "react-native";
import { describe, expect, it, vi } from "vitest";
import { initialData, parsePackage } from "@utopia/runtime/package";


for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-media-library", "expo-notifications", "expo-sensors", "expo-sharing"]) vi.doMock(m, () => ({}));
vi.doMock("expo", async () => ({ ...(await vi.importActual<object>("expo-modules-core")), requireOptionalNativeModule: () => null, reloadAppAsync: async () => undefined, isRunningInExpoGo: () => false }));
vi.doMock("expo-router", () => ({ router: { push: vi.fn(), replace: vi.fn() }, usePathname: () => "/", useFocusEffect: () => undefined, useNavigation: () => ({ isFocused: () => true, addListener: () => () => undefined, dispatch: vi.fn() }), useLocalSearchParams: () => ({}), Stack: { Screen: () => null } }));
vi.doMock("react-native-safe-area-context", () => ({ SafeAreaView: View, useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
const changed: (() => void)[] = [];
vi.doMock("@utopia/sync/storage", async (orig) => ({ ...(await orig<object>()), onChanged: (f: () => void) => (changed.push(f), () => undefined) }));
const disk = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, v: string) => void disk.set(k, String(v)), removeItem: (k: string) => void disk.delete(k), clear: () => disk.clear(), key: (i: number) => [...disk.keys()][i] ?? null, get length() { return disk.size; } } });

await import("@utopia/tools/register");
const { landShare, library } = await import("@utopia/device/device");
const { useApp } = await import("../src/shell/useApp");
const { AppRuntime } = await import("@utopia/runtime/runtime"), { UserError } = await import("@utopia/util/say");
const { newShare, slice, within } = await import("@utopia/runtime/session/shared");

const ID = "group-expenses";
type Row = { id: string; what: string; amount: number; payer: string };
const row = (id: string, what: string): Row => ({ id, what, amount: 10, payer: "me" });
const wait = () => new Promise((r) => setTimeout(r, 200));
const rows = () => Object.fromEntries((library.data(ID)!.expenses as unknown as Row[]).map((r) => [r.id, r]));
/** Another person's round arrives: their copy of the app's data (their own screen state in it) is applied as syncShared applies it, then the screens are told. */
const arrives = async (their: (d: any) => void) => {
  const theirs = structuredClone(slice(library.snapshot(), ID)) as any;
  their(theirs.data[ID]);
  await act(async () => { library.apply(within(library.snapshot(), ID, theirs)); changed.forEach((f) => f()); await wait(); });
};
async function typing() {
  disk.clear();
  library.install(parsePackage(JSON.parse(readFileSync(`apps/${ID}.utopia.json`, "utf8"))));
  library.grant(ID);
  library.save(ID, { members: [{ label: "Me", value: "me" }], expenses: [row("x1", "Cabin"), row("x2", "Gas")] } as never);
  const h = renderHook(() => useApp(ID));
  await act(async () => void (await wait()));
  await act(async () => { await h.result.current.runtime!.onAction({ action: { name: "edit", context: { id: "x1" } } } as never); });
  await act(async () => { h.result.current.runtime!.write("/draft/what", "Cabin by me"); await wait(); });
  return h;
}
const save = async (h: Awaited<ReturnType<typeof typing>>) => act(async () => { await h.result.current.runtime!.onAction({ action: { name: "save", context: {} } } as never); await wait(); });

describe("edit form during a shared round", () => {
  it("another row changes: the typed text is saved and the other change is there", async () => {
    const h = await typing();
    await arrives((d) => { d.expenses[1].what = "Fuel"; });
    expect(h.result.current.runtime!.current).toBe("add");
    await save(h);
    expect([rows().x1.what, rows().x2.what]).toEqual(["Cabin by me", "Fuel"]);
  });
  it("the same row changes: the typed field wins", async () => {
    const h = await typing();
    await arrives((d) => { d.expenses[0].what = "Cabin by them"; });
    await save(h);
    expect(rows().x1.what).toBe("Cabin by me");
  });
  it("another person has a form of their own open: theirs does not replace this one", async () => {
    const h = await typing();
    await arrives((d) => { d.draft = { ...d.draft, what: "Their typing" }; d.ui = { ...d.ui, editing: "x2" }; });
    await save(h);
    expect([rows().x1.what, rows().x2.what]).toEqual(["Cabin by me", "Gas"]);
  });
  it("somebody deletes the entry being edited: it stays away, and Save makes a new one of what was typed", async () => {
    const h = await typing();
    await arrives((d) => { d.expenses = d.expenses.filter((r: Row) => r.id !== "x1"); });
    expect(Object.keys(rows())).toEqual(["x2"]);
    await save(h);
    expect(Object.values(rows()).map((r) => r.what).sort()).toEqual(["Cabin by me", "Gas"]);
    expect(rows().x1).toBeUndefined();
  });
});

describe("a shared app's other forms (Money: a bill, an amount)", () => {
  const M = "money", mine = { bdraft: { name: "Rent, half typed" }, mdraft: { amount: 7 } };
  const start = (data: object) => { disk.clear(); library.install(parsePackage(JSON.parse(readFileSync(`apps/${M}.utopia.json`, "utf8")))); library.save(M, { bills: [], settings: { currency: "USD" }, ...data } as never); };
  const at = () => library.data(M) as any;
  /** A round as the device lands it, bringing what another person has. */
  const lands = (their: (d: any) => void) => { const sent = slice(library.snapshot(), M), theirs = structuredClone(sent) as any; their(theirs.data[M]); landShare(M, { ...theirs, members: {} }, sent); };
  it("what is half typed is sent to nobody", () => {
    start(mine);
    expect(JSON.stringify(slice(library.snapshot(), M).data)).not.toContain("half typed");
    lands((d) => { d.bills = [{ id: "b", name: "Water", amount: 5 }]; });
    expect(JSON.stringify(library.sharedBase(M))).not.toContain("half typed");
  });
  it("another person's half-typed text (an older Utopia sends it) replaces nothing here and doesn't show; their entries and settings arrive", () => {
    start(mine);
    for (let i = 0; i < 10; i++) lands((d) => { d.bdraft = { name: "theirs" }; d.mdraft = {}; d.bills = [...d.bills, { id: `b${i}`, name: `Bill ${i}`, amount: i }]; d.settings = { currency: "EUR" }; });
    expect([at().bdraft, at().mdraft]).toEqual([mine.bdraft, mine.mdraft]);
    expect([at().bills.length, at().settings.currency]).toEqual([10, "EUR"]);
    start({});
    lands((d) => { d.bdraft = { name: "theirs" }; });
    expect(JSON.stringify(at())).not.toContain("theirs");
  });
  it("a share from before, with half-typed text in what it holds: nothing is taken for a deletion or a change", () => {
    start(mine);
    const held = slice(library.snapshot(), M) as any;
    localStorage.setItem(`utopia:shareBase:${M}`, JSON.stringify({ ...held, data: { [M]: { ...held.data[M], bdraft: { name: "old" } } } }));
    expect(library.sharedBase(M).data).toEqual(slice(library.snapshot(), M).data);
  });
});

describe("Ben changes the title of Asha's entry with a photo and a recording", () => {
  const STAYS = /^This file is only with the person who added it/;
  /** One of the two devices is running; the other's stored library waits in `other`. */
  const swap = (other: Map<string, string>) => { const mine = new Map(disk); disk.clear(); other.forEach((v, k) => disk.set(k, v)); return mine; };
  it.each([
    ["my-day", "tasks", "title"],
    ["split-bills", "expenses", "what"],
  ])("%s: her file names stay, at his place and at hers, and he is told where the files are", async (app, list, title) => {
    const { elsewhere } = await import("@utopia/util/elsewhere"), { named } = await import("@utopia/device/mediaStore"), { newShare } = await import("@utopia/runtime/session/shared");
    vi.stubGlobal("caches", { open: async () => ({ match: async () => undefined }) });
    const photo = `file:///var/mobile/Containers/Data/Application/A1/Documents/f-${app}-0123456789abcdef.jpg`, audio = `media:f-${app}-fedcba9876543210.m4a`;
    const start = () => { disk.clear(); library.install(pkg); library.grant(app); library.setShare(app, share); };
    const share = { ...newShare("nostr", app), relay: "http://127.0.0.1:9" }; // nothing listens there
    const pkg = parsePackage(JSON.parse(readFileSync(`apps/${app}.utopia.json`, "utf8"))), demo = initialData(pkg) as any, id = demo[list][0].id, hers = () => (library.data(app) as any)[list].find((r: any) => r.id === id);
    start(); library.save(app, { ...demo, [list]: demo[list].map((r: any) => (r.id === id ? { ...r, photo, audio } : r)) } as never);
    const sent = structuredClone(slice(library.snapshot(), app)), asha = new Map(disk);
    start(); landShare(app, { ...sent, members: {} } as never, slice(library.snapshot(), app)); // Ben's first round
    expect([hers().photo, hers().audio]).toEqual([photo, audio]);
    expect(await elsewhere.note(photo)).toMatch(STAYS);
    expect(await elsewhere.note(audio)).toMatch(STAYS);
    const h = renderHook(() => useApp(app)); await act(async () => void (await wait()));
    const tap = (name: string, context = {}) => act(async () => { await h.result.current.runtime!.onAction({ action: { name, context } } as never); await wait(); });
    await tap("edit", { id }); await tap("cancel");
    expect([hers().photo, hers().audio]).toEqual([photo, audio]);
    await tap("edit", { id }); await act(async () => { h.result.current.runtime!.write(`/draft/${title}`, "Changed by Ben"); await wait(); }); await tap("save");
    expect([hers()[title], hers().photo, hers().audio]).toEqual(["Changed by Ben", photo, audio]);
    const back = structuredClone(slice(library.snapshot(), app)); h.unmount();
    swap(asha); landShare(app, { ...back, members: {} } as never, slice(library.snapshot(), app)); // Asha's next round
    expect([hers()[title], hers().photo, hers().audio]).toEqual(["Changed by Ben", photo, audio]);
    expect([...named(false)].sort()).toEqual([`f-${app}-0123456789abcdef.jpg`, `f-${app}-fedcba9876543210.m4a`]); // so the clean-up keeps both files
    library.setShare(app, null);
    expect(elsewhere.note(photo)).toBeUndefined(); // not shared: nothing is said, as before
    vi.unstubAllGlobals();
  });
});

describe("someone who only reads the share", () => {
  const wall = "Ask its owner", none = "http://127.0.0.1:9";
  /** The app shared with a person who may write, and what the screen tells them. */
  async function shared(app: string, list: string) {
    disk.clear();
    library.install(parsePackage(JSON.parse(readFileSync(`apps/${app}.utopia.json`, "utf8"))));
    library.grant(app);
    library.save(app, { [list]: [{ id: "x1", name: "Water", what: "Water", amount: 5, day: 3, payer: "me" }] } as never);
    const c = { ...newShare("nostr", app), relay: none, role: "editor" as const };
    library.setShare(app, c);
    const h = renderHook(() => useApp(app)), told: string[] = [];
    await act(async () => void (await wait()));
    const rt = () => h.result.current.runtime!;
    return {
      h, told, stored: () => library.data(app) as any, screen: () => rt().data as any,
      type: (path: string, v: unknown) => act(async () => { rt().write(path, v); await wait(); }),
      tap: (name: string) => act(async () => { (rt() as any).host.toast = (m: string) => told.push(m); await rt().onAction({ action: { name, context: {} } } as never); await wait(); }),
      /** The owner's round lands: this person's role is now `role`. */
      role: (role: "viewer" | "editor") => act(async () => {
        library.setShare(app, { ...library.shareOf(app)!, role });
        const now = slice(library.snapshot(), app);
        landShare(app, { ...now, members: { [c.me]: { key: "k", role, at: 1 } } } as never, now);
        changed.forEach((f) => f()); await wait();
      }),
      round: () => act(async () => { changed.forEach((f) => f()); await wait(); }),
      end: () => { h.unmount(); library.setShare(app, null); },
    };
  }
  it.each([["money", "bdraft", "name", "bills", "save_bill"], ["group-expenses", "draft", "what", "expenses", "save"]])("%s: what is typed stays in the form, and Save says why it can't, never that it did", async (app, form, field, list, save) => {
    const s = await shared(app, list);
    await s.type(`/${form}/amount`, 7);
    await s.type(`/${form}/${field}`, "typed while I could write");
    await s.role("viewer"); // the owner takes the right away while the form is open
    expect(s.screen()[form][field]).toBe("typed while I could write");
    await s.type(`/${form}/${field}`, "typed as a reader");
    await s.round();
    expect([s.screen()[form][field], s.stored()[form][field]]).toEqual(["typed as a reader", "typed as a reader"]);
    await s.tap(save);
    expect(s.told.join()).toContain(wall);
    expect(s.told).toHaveLength(1); // no "Expense saved"
    expect([s.screen()[form][field], s.screen()[list].length, s.stored()[list].length]).toEqual(["typed as a reader", 1, 1]);
    await s.role("editor"); // let back in: the same text can be saved
    await s.tap(save);
    expect(s.stored()[list].map((r: any) => r[field])).toContain("typed as a reader");
    s.end();
  });
  it("the share has ended: the app is their own again, and Save really saves", async () => {
    const s = await shared("group-expenses", "expenses");
    await s.type("/draft/amount", 7);
    await s.role("viewer");
    await s.type("/draft/what", "Lunch");
    library.setShare("group-expenses", null);
    await s.round();
    await s.tap("save");
    expect([s.told.join(), s.stored().expenses.map((r: any) => r.what)]).toEqual([expect.stringMatching(/saved/i), expect.arrayContaining(["Lunch"])]);
    s.end();
  });
});

describe("the device refuses what an app wants to store", () => {
  /** Group Expenses with a new expense typed in, on a device that answers a save with `refuse`. */
  const filled = (refuse: () => unknown) => {
    const told: string[] = [], app = parsePackage(JSON.parse(readFileSync(`apps/${ID}.utopia.json`, "utf8"))); let full = false;
    const rt = new AppRuntime(app, { members: [{ label: "Me", value: "me" }], expenses: [row("x1", "Cabin")] } as never, { save: () => (full ? refuse() : undefined), toast: (m) => void told.push(m) });
    rt.write("/draft/amount", 7); rt.write("/draft/what", "Lunch"); full = true;
    return { rt, told, save: () => rt.onAction({ action: { name: "save", context: {} } } as never) };
  };
  it("with a reason: the person hears that and nothing else, and the form is as it was", async () => {
    const { rt, told, save } = filled(() => { throw new UserError("This build keeps an app's data under {cap} MB", { cap: 1 }); });
    expect(await save()).toEqual({ status: "rejected", errors: ["This build keeps an app's data under 1 MB"] });
    expect(told).toEqual(["This build keeps an app's data under 1 MB"]);
    expect([(rt.data as any).draft.what, (rt.data as any).expenses.length]).toEqual(["Lunch", 1]);
  });
  it("and says it in its banner (a full disk): the app doesn't say it saved", async () => {
    const { told, save } = filled(() => false);
    expect((await save()).status).toBe("rejected");
    expect(told).toEqual([]);
  });
  it("the app was removed meanwhile: the person hears it, and never \"saved\"", async () => {
    const { told, save } = filled(() => "Group Expenses is no longer on this device, so this wasn't saved");
    expect((await save()).status).toBe("rejected");
    expect(told).toEqual(["Group Expenses is no longer on this device, so this wasn't saved"]);
  });
  /** An action that waits for the camera, adds the typed expense and empties the form; what happens during the wait is `meanwhile`, then every save is refused. */
  const waited = async (meanwhile: (rt: InstanceType<typeof AppRuntime>) => unknown, reads?: string) => {
    const told: string[] = [], app = structuredClone(parsePackage(JSON.parse(readFileSync(`apps/${ID}.utopia.json`, "utf8")))) as any;
    app.utopia.actions.snap = [{ native: "photo", into: "/draft/photo" }, { add: "/expenses", item: { id: "x9", what: { "@path": "/draft/what" }, amount: 7, payer: "me" } }, { set: "/draft/what", to: "" }];
    app.utopia.actions.other = [{ add: "/expenses", item: { id: "x5", what: "Bus", amount: 3, payer: "me" } }];
    let full = false, only: string | undefined, picked = (_: string) => undefined as void, stored: any;
    const rt = new AppRuntime(app, { members: [{ label: "Me", value: "me" }], expenses: [row("x1", "Cabin")] } as never, {
      save: (d) => { if (full) throw new UserError("Too large"); stored = d; }, reads: () => only, toast: (m) => void told.push(m), native: () => new Promise((r) => { picked = r as never; }),
    });
    rt.write("/draft/what", "Lunch");
    const going = rt.onAction({ action: { name: "snap", context: {} } } as never);
    await meanwhile(rt);
    if (reads) { only = reads; rt.relink(); } else full = true;
    picked("media:f-1");
    const { status } = await going;
    return { told, status, data: rt.data as any, stored };
  };
  it("after a wait: what was typed and added meanwhile stays, and only what the action did is taken back", async () => {
    const { told, data } = await waited(async (rt) => { rt.write("/draft/note", "typed while the camera was open"); await rt.onAction({ action: { name: "other", context: {} } } as never); });
    expect(told).toEqual(["Too large"]);
    expect([data.draft.note, data.draft.what, data.expenses.map((e: any) => e.id)]).toEqual(["typed while the camera was open", "Lunch", ["x1", "x5"]]);
  });
  it("after a wait: a word typed into the very field the action empties stays too", async () => {
    const { data } = await waited((rt) => rt.write("/draft/what", "Dinner"));
    expect([data.draft.what, data.expenses.map((e: any) => e.id)]).toEqual(["Dinner", ["x1"]]);
  });
  it("after a wait: made a reader meanwhile, what was typed is still in the form and in the store", async () => {
    const { data, stored, told } = await waited((rt) => rt.write("/draft/note", "typed while the camera was open"), "You can read Group Expenses, not change it");
    expect(told).toEqual(["You can read Group Expenses, not change it"]);
    expect([data.draft.note, stored.draft.note, data.draft.what, data.expenses.map((e: any) => e.id)]).toEqual(["typed while the camera was open", "typed while the camera was open", "Lunch", ["x1"]]);
  });
  it("it takes it: the app's own words come, once", async () => {
    const { told, save } = filled(() => true);
    expect((await save()).status).toBe("ok");
    expect(told).toEqual([expect.stringMatching(/saved/i)]);
  });
});
