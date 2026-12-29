// ADR 0167: a workspace shared with other people. Real relay on the loopback, a storage of its own per device, nothing outside.
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { parsePackage } from "@utopia/runtime/package";
import { shareText } from "@utopia/runtime/session/shared";
import { open, space } from "@utopia/runtime/session/sync";
import { read as readInvite } from "@utopia/runtime/session/invite";
import { parseV1 } from "./support/v1";
const keys = vi.hoisted(() => ({ made: 0 })); // how often a key was made from a code: seconds of work on a phone
vi.mock("@noble/hashes/pbkdf2.js", async (orig) => { const m = await orig<typeof import("@noble/hashes/pbkdf2.js")>(); return { ...m, pbkdf2: (...a: Parameters<typeof m.pbkdf2>) => (keys.made++, m.pbkdf2(...a)) }; });
vi.mock("@utopia/util/switches.json", () => import("./support/switchesOn")); // these features may ship switched off

vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), Platform: { OS: "web" }, Alert: {}, AppState: {}, Linking: {}, Share: {} }));
vi.mock("@utopia/net/secrets", () => ({ secret: (n: string) => globalThis.localStorage.getItem(`utopia:${n}`) ?? "", setSecret: (n: string, v: string) => (v ? globalThis.localStorage.setItem(`utopia:${n}`, v) : globalThis.localStorage.removeItem(`utopia:${n}`)) }));
const disks = new Map<string, Map<string, string>>();
let store = new Map<string, string>();
const on = (d: string) => (store = disks.get(d) ?? disks.set(d, new Map()).get(d)!);
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, String(v)), removeItem: (k: string) => void store.delete(k), clear: () => store.clear(), key: (i: number) => [...store.keys()][i] ?? null, get length() { return store.size; } } });
vi.setConfig({ testTimeout: 90_000 }); // the machine runs these at the lowest priority
const { library } = await import("@utopia/device/device");
const { door } = await import("@utopia/device/shareDoor");
const ws = await import("@utopia/device/workspace");
const team = await import("@utopia/device/workspaceShare");
const people = await import("@utopia/device/sharePeople");
const { workspaces } = await import("@utopia/runtime/perms");
library.syncSoon = (() => undefined) as never; // rounds happen when a test asks for one

type Rows = { items: { id: string; text: string }[] };
const make = (id: string, name = id) => parseV1({ name, description: "d", utopia: { v: 1, id }, messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: "https://utopia.dev/catalog/v1", dataModel: { items: [] }, components: [{ id: "root", component: "Text", text: "x" }] } }] });
const put = (id: string, ...text: string[]) => { if (!library.get(id)) library.install(make(id)); library.save(id, { items: text.map((t, i) => ({ id: `${id}${i}`, text: t })) }); };
const texts = (id: string) => ((library.data(id) as Rows | undefined)?.items ?? []).map((x) => x.text).sort();

let relay = "", n = 0, server: { close(): void };
beforeAll(async () => {
  process.env.RELAY_DIR = mkdtempSync(join(tmpdir(), "relay-ws-"));
  process.env.RELAY_RATE = "100000"; // many devices behind one address here
  // @ts-expect-error tsx-only script path
  const { relay: r } = await import("../scripts/relay.mts");
  await new Promise<void>((ok) => r.listen(0, ok));
  relay = `http://127.0.0.1:${(r.address() as { port: number }).port}`;
  server = r;
});
afterAll(() => server.close());

/** The owner's device with a shared workspace of these apps. Every test has devices of its own. */
const family = async (...apps: string[]) => {
  const a = `a${++n}`; on(a);
  for (const x of apps) put(x, `${x} of Asha`);
  const id = ws.create("Family");
  for (const x of apps) ws.assign(id, x, true);
  await team.share(id, relay);
  await library.syncShared(team.indexId(id));
  return { a, id, index: team.indexId(id) };
};
/** One round of a device: the list first, then each app in it. */
const round = async (d: string, index: string) => { on(d); await library.syncShared(index).catch(() => undefined); for (const x of team.settle(index)) await library.syncShared(x).catch(() => undefined); };
/** Someone joins and the owner lets them in. */
const enter = async (f: { a: string; index: string }, d: string, role: "editor" | "viewer", mine: () => void = () => undefined) => {
  on(f.a); const text = shareText(library.shareOf(f.index)!);
  on(d); mine(); await library.join(text, d); const m = library.shareOf(f.index)!.me;
  await round(f.a, f.index); await library.admit(f.index, m, role);
  await round(f.a, f.index); await round(d, f.index); await round(d, f.index);
  return m;
};

describe("what goes along and what never does", () => {
  it("only confirmed apps are in the list; Workflows, Utopia's own and an app added later without a yes are not", async () => {
    const f = await family("notes"); on(f.a);
    put("workflows", "mine"); put("diary", "secret");
    ws.assign(f.id, "workflows", true); ws.assign(f.id, "diary", true); // as an own 2.8.7 device does through device sync
    expect(team.indexOf(f.id).apps.map((x) => x.id)).toEqual(["notes"]);
    expect(team.settle(f.index)).toEqual(["notes"]);
    expect(workspaces.get(f.id)!.apps).toEqual(["notes", "workflows", "diary"]); // still in it here, not sent
    expect(() => team.add(f.id, "workflows")).toThrow(/can't be shared/);
    team.add(f.id, "diary");
    expect(team.settle(f.index)).toEqual(["notes", "diary"]);
  });
  it("an app the other person already has is never taken over: it waits for a choice, and their data stays where it is", async () => {
    const f = await family("notes", "trips");
    await enter(f, "ben1", "editor", () => put("notes", "Ben's private note"));
    on("ben1");
    expect(team.waiting(f.id)).toEqual([{ id: "notes", name: "notes", join: false }]);
    expect(texts("notes")).toEqual(["Ben's private note"]);
    expect(workspaces.get(f.id)!.apps).toEqual(["trips"]);
    expect(team.settle(f.index)).not.toContain("notes");
    on(f.a); const s = space(library.shareOf(f.index)!.code), got = (await (await fetch(`${relay}/s/${s.id}`)).json()) as { rev: number; blob: never }, held = JSON.stringify(open(s.key, got.blob, s.id, got.rev));
    expect(held).toContain("trips"); // it was opened: the list is there
    expect(held).not.toContain("private note");
    on("ben1"); team.take(f.id, "notes", "skip");
    expect(team.waiting(f.id)).toEqual([]);
    expect(() => { team.unskip(f.id, "notes"); team.take(f.id, "notes", "join"); }).toThrow(/never part of that share/);
  });
  it("a list that names Utopia's own apps or games is not followed", async () => {
    const f = await family("notes"); on(f.a);
    library.change(f.index, () => ({ apps: ["sys-home", "wg-x", "ws-0123456789abcdef", "workflows"].map((id) => ({ id, name: id, by: "x", at: 1 })) }) as never);
    expect(team.settle(f.index)).toEqual([]);
    expect(workspaces.get(f.id)!.apps).toEqual(["notes"]);
  });
});

describe("an app from a template whose id begins with ws-", () => {
  const app = JSON.parse(readFileSync("templates/workspace/ws-date-title.utopia.json", "utf8")), id = "ws-date-title", titles = () => ((library.data(id)?.records ?? []) as { name: string }[]).map((r) => r.name);
  const add = (name: string) => library.save(id, { ...library.data(id), records: [{ id: name, name, date: "2026-12-24" }] } as never);
  const seen = async () => { const { installed } = await import("@utopia/device/home"), { buildIndex } = await import("@utopia/runtime/search"); return { home: installed().map((a) => a.utopia.id), found: [...new Set(buildIndex().map((x) => x.appId))] }; };
  it("is on Home and in search, and goes to others on its own; a real list stays hidden", async () => {
    const f = await family("notes"); on(f.a); library.install(parsePackage(app)); library.grant(id); add("Dentist");
    const s = await seen(); expect(s.home).toContain(id); expect(s.found).toContain(id); expect(s.home).not.toContain(f.index);
    await library.share(id, relay, "Asha"); const text = shareText(library.shareOf(id)!), b = `t${n}`; on(b); await library.join(text, "Ben"); const m = library.shareOf(id)!.me;
    on(f.a); await library.syncShared(id); await library.admit(id, m, "editor"); on(b); await library.syncShared(id); await library.syncShared(id); expect(titles()).toEqual(["Dentist"]); expect((await seen()).home).toContain(id);
    add("Dentist moved"); await library.syncShared(id); on(f.a); await library.syncShared(id); expect(titles()).toEqual(["Dentist moved"]);
  });
  it("goes into a shared workspace and reaches the others", async () => {
    const f = await family("notes"); on(f.a); library.install(parsePackage(app)); add("Dentist"); expect(team.stateOf(id)).toBe("goes"); team.add(f.id, id); expect(team.goingApps(f.index)).toContain(id);
  });
});

describe("taking out, leaving, stopping", () => {
  it("an app taken out stays with everyone, the owner is told, and can put it back", async () => {
    const f = await family("notes", "trips"); on(f.a);
    library.change(f.index, () => ({ apps: team.indexOf(f.id).apps.filter((x) => x.id !== "trips"), out: [{ id: "trips", name: "trips", by: "ben", at: 1 }] }) as never); // what an editor's round brings
    team.settle(f.index);
    expect(library.get("trips")).toBeTruthy();
    expect(texts("trips")).toEqual(["trips of Asha"]);
    expect(library.inbox().map((x) => x.title).join()).toContain("took trips out of Family");
    team.putBack(f.id, "trips");
    expect(team.settle(f.index)).toEqual(["notes", "trips"]);
  });
  it("the note about an app taken out names Settings only while it can be put back there", async () => {
    const f = await family("notes", "trips"), switches = (await import("@utopia/util/switches.json")).default as Record<string, boolean>, said: string[] = [];
    for (const is of [true, false]) {
      on(f.a); switches.workspaceShareAndHandOver = is;
      try {
        library.change(f.index, () => ({ apps: [{ id: "notes", name: "notes", by: "ann", at: 1 }], out: [{ id: "trips", name: "trips", by: "ben", at: 1 }] }) as never);
        store.delete("utopia:inbox"); team.settle(f.index);
        said.push(library.inbox().find((x) => x.title.includes("took trips"))?.body ?? "nothing");
        if (is) { team.putBack(f.id, "trips"); team.settle(f.index); }
      } finally { switches.workspaceShareAndHandOver = true; }
    }
    expect(said).toEqual(["Everyone keeps their copy. You can put it back in Settings, Workspaces.", "Taken out. Everyone keeps their copy"]);
  });
  it("leaving keeps the apps as own copies, and nothing of the list lies in Recently removed", async () => {
    const g = await family("notes"); on(g.a);
    await team.leave(g.id);
    expect(library.ids()).toEqual(["notes"]);
    expect(library.trash()).toEqual([]);
    expect(texts("notes")).toEqual(["notes of Asha"]);
    expect(workspaces.get(g.id)).toBeNull();
  });
  it("an app shared on its own moves in: its old share ends and it goes along", async () => {
    const f = await family("notes"); on(f.a); put("trips", "Rome");
    await library.share("trips", relay, "Asha");
    expect(() => team.add(f.id, "trips")).toThrow(/Stop sharing/);
    await team.moveIn(f.id, "trips");
    expect(library.shares().trips).toBeUndefined();
    expect(team.settle(f.index)).toEqual(["notes", "trips"]);
    expect(texts("trips")).toEqual(["Rome"]);
  });
});

describe("who runs a schedule", () => {
  it("the owner's device, until an editor chooses another on that device", async () => {
    const f = await family("notes"); on(f.a);
    expect(team.runsHere("notes")).toBe(true);
    await enter(f, "ben2", "editor"); on("ben2");
    expect(team.runsHere("notes")).toBe(false);
    team.runHere("notes");
    expect(team.runsHere("notes")).toBe(true);
    await round("ben2", f.index); await round(f.a, f.index);
    expect(team.runsHere("notes")).toBe(false);
  });
});

describe("a reader", () => {
  it("is told, in words, that nothing changes; what only this screen shows still does", async () => {
    const f = await family("notes");
    await enter(f, "cara1", "viewer"); on("cara1");
    expect(team.refusal("notes", { items: [] }, { items: [], draft: "x" } as never)).toBeNull();
    expect(team.refusal("notes", { items: [] }, { items: [{ id: "1" }] } as never)?.message).toMatch(/You can read Family/);
  });
  it("many deleted rows are counted by id, whatever else moved", () => {
    expect(team.rowsGone({ items: [{ id: "1" }, { id: "2" }, { id: "3" }], n: 1 } as never, { items: [{ id: "3" }], n: 2 } as never)).toBe(2);
    expect(team.rowsGone(undefined, { items: [] } as never)).toBe(0);
  });
});

describe("what the screens say", () => {
  it("before sharing it names what goes, what doesn't and why; nothing is shared until the yes", async () => {
    on(`a${++n}`); put("notes", "x"); put("workflows", "y");
    const id = ws.create("Family"); ws.assign(id, "notes", true); ws.assign(id, "workflows", true);
    const text = people.plan(id).join("\n");
    expect(text).toMatch(/get these apps.*notes\./);
    expect(text).toMatch(/don't get: workflows \(always stays with you\)/);
    expect(text).toContain(people.staysBehind()); // no relay with an address is set here: the public relays
    expect(team.shareOf(id)).toBeNull();
    people.confirmFirst(people.plan(id), "Share", () => team.share(id, relay));
    expect(people.peopleState().confirm).toHaveLength(1);
    expect(team.shareOf(id)).toBeNull();
    await people.answered();
    expect(team.shareOf(id)?.role).toBe("owner");
    expect(people.peopleState().confirm).toEqual([]);
  });
  it("says photos and files stay behind with a public relay and with one with an address, for an app and a workspace", async () => {
    on(`a${++n}`); put("diary", "x");
    const said = "Photos and files stay behind: the people you share with don't get them.", id = ws.create("Home");
    ws.assign(id, "diary", true);
    expect(people.peopleState({ id: "diary" }).alone).toEqual([{ stays: said }]); // no relay set: the public ones
    expect(people.plan(id)).toContain(said);
    await library.share("diary", relay, "Asha");
    expect(people.peopleState({ id: "diary" }).shared[0]?.stays).toBe(said); // beside its link and QR
    people.anewFirst("diary");
    expect(people.peopleState({ id: "diary" }).confirm[0]?.lines.map((l) => l.text)).toContain(said);
    people.dropQuestion();
  });
  it("someone who asked to join sees the code their request carries, and no workspace yet", async () => {
    const f = await family("notes"); on(f.a); const text = shareText(library.shareOf(f.index)!);
    on("dev9"); await library.join(text, "Dev");
    expect(people.shareRows("none").joining).toHaveLength(1);
    expect(workspaces.get(f.id)).toBeNull();
    team.settle(f.index);
    expect(people.shareRows("none").joining).toEqual([]);
  });
});

describe("an owner who is out of reach", () => {
  it("a member reads why nothing arrives, and shares their own copy anew only after a yes", async () => {
    const f = await family("notes"); await enter(f, "ben2", "viewer"); on("ben2");
    put("trips", "Ben's trip"); ws.assign(f.id, "trips", true);
    const was = library.shareOf(f.index)!, real = door.standing;
    try {
      for (const [stuck, text] of [["silent", /for a long time/], ["gone", /is gone/]] as const) {
        door.standing = () => ({ stuck });
        const [card, ...more] = people.peopleState({ id: f.index }).shared[0].stuck; // for this screen only, nothing of it is sent: `anew` draws "Share my copy anew", where sharing workspaces is on (off: share-stuck.test.ts)
        expect([card, more]).toEqual([{ anew: [expect.anything()], text: expect.stringMatching(text) }, []]);
        expect(card.text).toContain("share your copy anew");
      }
    } finally { door.standing = real; }
    people.anewFirst(f.index);
    expect(library.shareOf(f.index)!.code).toBe(was.code);
    await people.answered();
    const now = library.shareOf(f.index)!;
    expect(now.role).toBe("owner");
    expect(now.code).not.toBe(was.code);
    expect(workspaces.get(f.id)!.share).toEqual({ role: "owner", owner: now.owner });
    expect(texts("trips")).toEqual(["Ben's trip"]);
    expect(team.settle(f.index)).toContain("trips");
    await library.syncShared(f.index);
    expect(Object.keys(library.sharedBase(f.index).members!)).toEqual([now.me]);
    await round(f.a, f.index); // the old share is untouched
    expect(library.shareOf(f.index)!.code).toBe(was.code);
    expect(team.indexOf(f.id).apps.map((x) => x.id)).toEqual(["notes"]);
  });
  it("one shared app: a reader's copy goes on as their own share, with every row", async () => {
    on("own1"); put("notes", "a", "b"); await library.share("notes", relay, "Asha"); const text = shareText(library.shareOf("notes")!);
    on("rd1"); await library.join(text, "Ben"); const was = library.shareOf("notes")!;
    await team.anew("notes");
    expect(library.shareOf("notes")).toMatchObject({ role: "owner", relay: was.relay });
    expect(library.shareOf("notes")!.code).not.toBe(was.code);
    expect(texts("notes")).toEqual(["a", "b"]);
  });
});

// ---- needs the closed files (shared.ts, invite.ts, device.ts): red until they are connected.
describe("needs the sharing layer", () => {
  it("three devices: apps arrive with their data, an edit reaches everyone, an app added later comes by itself", async () => {
    const f = await family("notes");
    await enter(f, "ben3", "editor"); await enter(f, "cara3", "viewer");
    on("ben3"); expect(texts("notes")).toEqual(["notes of Asha"]);
    put("notes", "notes of Asha", "from Ben");
    await round("ben3", f.index); await round(f.a, f.index);
    on(f.a); expect(texts("notes")).toEqual(["from Ben", "notes of Asha"]);
    put("trips", "Rome"); team.add(f.id, "trips");
    await round(f.a, f.index); await round("cara3", f.index);
    expect(texts("notes")).toEqual(["from Ben", "notes of Asha"]);
    expect(texts("trips")).toEqual(["Rome"]);
  });
  it("WS-1: an invitation holds no code of the workspace; once let in, the person reads", async () => {
    const f = await family("notes"); on(f.a);
    const { link } = await door.invite(f.index), code = library.shareOf(f.index)!.code, text = decodeURIComponent(link.slice(link.indexOf("#") + 1));
    expect(people.peopleState({ id: f.index }).shared[0].inviting[0].copy).toHaveLength(1); // the row the Copy link button is drawn in
    expect(text).not.toContain(code);
    expect(readInvite(text).session).not.toContain(code);
    on("ben4"); await library.join(text, "Ben");
    await round("ben4", f.index);
    expect(library.get("notes")).toBeNull();
    const m = library.shareOf(f.index)!.me;
    await round(f.a, f.index); await library.admit(f.index, m, "editor"); await round(f.a, f.index);
    await round("ben4", f.index); await round("ben4", f.index);
    expect(texts("notes")).toEqual(["notes of Asha"]);
  });
  it("WS-3: a reader's save is refused, the data and History stay as they were", async () => {
    const f = await family("notes");
    await enter(f, "cara5", "viewer"); on("cara5");
    const had = texts("notes"), past = library.history("notes").length;
    expect(had).toEqual(["notes of Asha"]);
    expect(() => put("notes", "changed")).toThrow(/You can read Family/);
    expect([texts("notes"), library.history("notes").length]).toEqual([had, past]);
  });
  it("a hand-over needs a yes; then the new owner decides and the old one edits", async () => {
    const f = await family("notes"), ben = await enter(f, "ben6", "editor");
    on(f.a); await door.offer(f.index, ben); await round(f.a, f.index); await round("ben6", f.index);
    expect(library.shareOf(f.index)!.role).toBe("editor"); // only offered
    await door.answer(f.index, true);
    await round("ben6", f.index); await round(f.a, f.index); await round("ben6", f.index); await round(f.a, f.index);
    on("ben6"); expect(library.shareOf(f.index)!.role).toBe("owner");
    on(f.a); expect(library.shareOf(f.index)!.role).toBe("editor");
  });
  it("a stand-in may ask, and the owner has 30 days to refuse; someone not named may not", async () => {
    const f = await family("notes"), ben = await enter(f, "ben7", "editor");
    on("ben7"); await expect(door.takeOver(f.index)).rejects.toThrow();
    on(f.a); await door.standIn(f.index, ben); await round(f.a, f.index); await round("ben7", f.index);
    await door.takeOver(f.index);
    await round("ben7", f.index); await round(f.a, f.index);
    const c = door.standing(f.index).claim!;
    expect(c.until - Date.now()).toBeGreaterThan(29 * 864e5);
    await door.refuse(f.index); await round(f.a, f.index); await round("ben7", f.index);
    expect(door.standing(f.index).claim).toBeUndefined();
    expect(library.shareOf(f.index)!.role).toBe("editor");
  });
  it("WS-4: a removal cut off after the old space was closed goes on by itself, and the owner keeps the share", async () => {
    const f = await family("notes"), ben = await enter(f, "ben8", "editor"); await enter(f, "cara8", "editor");
    on(f.a); const was = library.setShare;
    library.setShare = () => { throw new Error("app closed"); };
    await library.removeMember(f.index, [ben]).catch(() => undefined);
    library.setShare = was;
    await round(f.a, f.index); await round("cara8", f.index);
    on(f.a); expect(library.shareOf(f.index)?.role).toBe("owner");
    on("cara8"); expect(library.shareOf(f.index)).toBeTruthy();
    await round("ben8", f.index); expect(library.shareOf(f.index)).toBeNull();
  });
});
it("a round of a shared workspace's apps makes no key anew: the one of its code is kept", async () => {
  const f = await family("notes", "diary"); await round(f.a, f.index); const n = keys.made; expect(n, "control: they are counted").toBeGreaterThan(0);
  for (let i = 0; i < 3; i++) await round(f.a, f.index);
  expect(keys.made - n).toBe(0);
});
