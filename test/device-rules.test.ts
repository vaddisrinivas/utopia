// @no-shell
// The rules a managed device keeps (ADR 0172, packages/net/rules.ts): who may give them, what they limit and what they never do.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { keygen, sign } from "@utopia/spec/sign";
import { aiAllowed, allowedFor, hostAllowed, permAllowed, pinPolicyKey, policyBroken } from "@utopia/net/egress";
import { putPolicy } from "./support/policy";
import { localDay, utcDay } from "@utopia/util/date";
import { counted, type Days } from "@utopia/util/time";
import { dropRules, fixedLook, goOn, heard, managedApps, mayGoOn, onlineOn, relayDay, ruled, setHeld, takeRules, withoutManaged } from "@utopia/net/manage";
import { mayOpen, type Limits } from "@utopia/net/rules";
import "@utopia/native/asked"; // the library brings it: a browser has asked
import { lockedApp } from "@utopia/runtime/soloLock";
import { utopiaFunctions as fns } from "@utopia/runtime/functions";
import sets from "@utopia/device/ruleSets.json";
vi.mock("@utopia/util/switches.json", () => import("./support/switchesOn")); // these features may ship switched off

const owner = keygen(), other = keygen(), DAY = 864e5;
const text = (limits: Limits, more: object = {}, by = owner) => sign({ v: 1 as const, ws: "shop", wsName: "Shop", holds: ["till", "stock"], by: "Asha", to: "me1", n: 5, group: "counter", name: "Shop counter", limits, ...more }, by.secret);
const take = (limits: Limits, more: object = {}, by = owner) => takeRules(text(limits, more, by), owner.key, "me1");
let ls: Map<string, string>;
beforeEach(() => {
  ls = new Map([["utopia:wsIds", '["shop"]'], ["utopia:ws:shop", JSON.stringify({ id: "shop", owner: "x", apps: ["till", "stock"] })], ["utopia:pkg:till", "{}"]]);
  vi.stubGlobal("localStorage", { getItem: (k: string) => ls.get(k) ?? null, setItem: (k: string, v: string) => void ls.set(k, v), removeItem: (k: string) => void ls.delete(k), key: (i: number) => [...ls.keys()][i] ?? null, get length() { return ls.size; } });
});

describe("the administrator's file", () => {
  it("damaged, it lets nothing out instead of everything, and says so", () => {
    putPolicy({ hosts: ["a.com"] });
    expect(policyBroken()).toBe(false);
    ls.set("utopia:policy", '{"hosts":["a.com"');
    expect([hostAllowed("https://a.com"), permAllowed("camera"), aiAllowed("Claude"), policyBroken()]).toEqual([false, false, false, true]);
    putPolicy(null);
    expect([hostAllowed("https://a.com"), policyBroken()]).toEqual([true, false]);
  });
  it("changed after it was signed, it counts as damaged", () => {
    pinPolicyKey(owner.key);
    expect(putPolicy(sign({ hosts: ["a.com"] }, owner.secret))).toBe("");
    expect(hostAllowed("https://a.com")).toBe(true);
    ls.set("utopia:policy", ls.get("utopia:policy")!.replace("a.com", "b.com"));
    expect([hostAllowed("https://b.com"), policyBroken()]).toEqual([false, true]);
  });
});

describe("who may give rules", () => {
  it("only the owner, only to this device, only forward", () => {
    expect(take({ scope: "all", deny: ["camera"] }, {}, other)).toMatch(/owner/);
    expect(take({ scope: "all" }, { to: "me2" })).toMatch(/another device/);
    expect(takeRules({ ...text({ scope: "all", deny: ["camera"] }), n: 9 }, owner.key, "me1")).toMatch(/owner/);
    expect(take({ scope: "all", deny: ["camera"] })).toBe("");
    expect(take({ scope: "all" }, { n: 4 })).toMatch(/older/);
    expect(permAllowed("camera")).toBe(false);
    expect(take({ scope: "all" }, { n: 6 })).toBe("");
    expect(permAllowed("camera")).toBe(true);
  });
  it("a key that isn't a limit is refused, so rules can't switch anything on", () => {
    for (const bad of [{ allow: ["camera"] }, { enter: [{ do: "x" }] }, { look: { sync: "off" } }, { deny: "camera" }, { one: 3 }, { quiet: false }]) expect(take({ scope: "all", ...bad } as never), JSON.stringify(bad)).not.toBe("");
    expect(take({ scope: "workspace", one: "till" })).toMatch(/whole/);
    expect(take({ scope: "workspace", quiet: true })).toMatch(/whole/);
    expect(take({ scope: "workspace", ai: ["Claude"] })).toBe(""); // which AI may see a workspace's apps is a limit for those apps; a group of a workspace says it too (ADR 0172, 457a2742d)
  });
  it("a file of the administrator that is stricter still counts: the strictest wins", () => {
    putPolicy({ hosts: ["a.com", "b.com"], ai: [] });
    take({ scope: "all", hosts: ["b.com", "c.com"], ai: ["Claude"] });
    expect(["a", "b", "c"].map((h) => hostAllowed(`https://${h}.com`))).toEqual([false, true, false]);
    expect(aiAllowed("Claude")).toBe(false);
  });
});

describe("what they limit", () => {
  it("whole Utopia: apps, one app, permissions, addresses, AI", () => {
    take({ scope: "all", apps: ["till"], one: "till", deny: ["contacts"], hosts: ["shop.example"], ai: [] });
    expect([mayOpen("till"), mayOpen("diary"), mayOpen("sys-devices")]).toEqual([true, false, true]);
    expect(lockedApp()).toBe("till");
    expect([permAllowed("contacts"), hostAllowed("https://x.org"), allowedFor("hosts", "https://x.org", "diary"), aiAllowed("Claude")]).toEqual([false, false, false, false]);
    expect(allowedFor("relays", "https://relay.example", "sync")).toBe(true); // sync, and so the next rules, still get through
  });
  it("only this workspace's apps: Personal is untouched", () => {
    take({ scope: "workspace", deny: ["contacts", "ai"], hosts: ["shop.example"], apps: ["till"] });
    expect([mayOpen("till"), mayOpen("stock"), mayOpen("diary")]).toEqual([true, false, true]);
    expect([permAllowed("contacts", "till"), permAllowed("contacts", "diary"), permAllowed("contacts")]).toEqual([false, true, true]);
    expect([hostAllowed("https://x.org", "till"), hostAllowed("https://x.org", "diary")]).toEqual([false, true]);
  });
  it("one app only waits until that app is on the device", () => {
    take({ scope: "all", one: "stock" });
    expect(lockedApp()).toBeNull();
    ls.set("utopia:pkg:stock", "{}");
    expect(lockedApp()).toBe("stock");
  });
  it("damaged or changed rules close the workspace's apps and leave Personal open", () => {
    take({ scope: "all", deny: ["camera"] });
    for (const t of ["{", ls.get("utopia:rules:shop")!.replace("camera", "motion")]) {
      ls.set("utopia:rules:shop", t);
      expect([mayOpen("till"), mayOpen("diary")]).toEqual([false, true]);
    }
  });
  it("fixed look and quiet", () => {
    take({ scope: "all", quiet: true, look: { theme: "light", textScale: "large" } });
    expect(ruled("quiet")).toBe(true);
    expect(fixedLook()).toEqual({ "utopia:theme": "light", "utopia:textScale": "large" });
    expect(ls.get("utopia:theme")).toBe("light");
  });
  it("a device locked as lost opens nothing", () => {
    setHeld({ by: "Asha's phone", at: 1 });
    expect([lockedApp(), mayOpen("diary")]).toEqual(["sys-held", false]);
    setHeld(null);
    expect([lockedApp(), mayOpen("diary")]).toEqual([null, true]);
  });
});

describe("something else on the device is damaged", () => {
  const only = () => [permAllowed("contacts", "till"), hostAllowed("https://x.org", "till"), permAllowed("contacts", "diary")];
  it("the workspace's record or the list of workspaces: its limits stay, and its apps stay out of the person's own things", () => {
    ls.set("utopia:pkg:diary", "{}");
    take({ scope: "workspace", deny: ["contacts"], hosts: ["shop.example"], apps: ["till"] });
    const lib = { order: ["till", "diary", "stock"], apps: { till: 1, diary: 1, stock: 1 } };
    for (const [k, v] of [["utopia:ws:shop", "{"], ["utopia:ws:shop", null], ["utopia:wsIds", "["], ["utopia:wsIds", null]] as const) {
      if (v === null) ls.delete(k); else ls.set(k, v);
      expect(only(), `${k} ${v}`).toEqual([false, false, true]);
      expect(mayOpen("stock")).toBe(false);
      expect(withoutManaged(lib)).toEqual({ order: ["diary"], apps: { diary: 1 } });
    }
  });
  it("an app of the person's own under the same id stays theirs", () => {
    ls.set("utopia:ws:shop", JSON.stringify({ id: "shop", owner: "x", apps: ["till"] })); // their own "stock" was here before the workspace's
    ls.set("utopia:pkg:stock", "{}");
    take({ scope: "workspace", deny: ["contacts"] });
    take({ scope: "workspace", deny: ["contacts"] }, { n: 6 });
    for (const t of [ls.get("utopia:ws:shop")!, "{"]) {
      ls.set("utopia:ws:shop", t);
      expect([permAllowed("contacts", "till"), permAllowed("contacts", "stock")]).toEqual([false, true]);
      expect(withoutManaged({ order: ["till", "stock"] })).toEqual({ order: ["stock"] });
    }
  });
  it("rules that don't say which apps are the workspace's are refused", () => expect(take({ scope: "all" }, { holds: undefined })).not.toBe(""));
});

describe("no manager left", () => {
  const relayOn = (at: number) => onlineOn({ shop: localDay(at) }), kept = (ws: string) => (JSON.parse(ls.get(`utopia:rules:${ws}`)!) as { days: number }).days;
  it("moving the clock on by a day thirty times in a minute is one day, not thirty", () => {
    vi.spyOn(performance, "now").mockReturnValue(5000); take({ scope: "all", deny: ["camera"] }); for (let i = 0; i < 40; i++) relayOn(1e12); expect(kept("shop")).toBe(1); // the relay says the same date each time
    expect(mayGoOn("shop")).toBe(false);
  });
  it("changing the time zone to and fro thirty times on one day is one day: the relay's date is the same everywhere", async () => {
    const zone = process.env.TZ, real = globalThis.fetch;
    globalThis.fetch = (async () => new Response("{}", { headers: { date: "Wed, 23 Dec 2026 11:30:00 GMT" } })) as never;
    try {
      take({ scope: "all", deny: ["camera"] });
      for (let i = 0; i < 80; i++) { process.env.TZ = i % 2 ? "Pacific/Kiritimati" : "Pacific/Pago_Pago"; const said = await relayDay("https://relay.example"); expect(said).toBeTruthy(); onlineOn({ shop: said! }); }
    } finally { globalThis.fetch = real; if (zone === undefined) delete process.env.TZ; else process.env.TZ = zone; }
    expect(kept("shop")).toBe(1); expect(mayGoOn("shop")).toBe(false);
  });
  it("an older date from the relay adds nothing and sets nothing back", () => {
    take({ scope: "all", deny: ["camera"] }); const day = (d: string) => onlineOn({ shop: d });
    day("2026-12-23"); for (let i = 0; i < 40; i++) { day("2026-12-22"); day("2026-12-23"); }
    expect(kept("shop")).toBe(1); day("2026-12-24"); expect(kept("shop")).toBe(2); expect(mayGoOn("shop")).toBe(false);
  });
  const DEC = (n: number) => utcDay(Date.parse("2026-12-23T12:00:00Z") + n * DAY);
  it("one date far ahead from the relay, then right ones: with the manager gone the person can still end it after the usual days", () => {
    take({ scope: "all", deny: ["camera"] }); const day = (d: string) => onlineOn({ shop: d });
    day(DEC(0)); day("2030-01-01"); heard("shop"); for (let i = 1; i <= 29; i++) day(DEC(i)); expect(mayGoOn("shop")).toBe(false);
    day(DEC(30)); day(DEC(31)); expect(mayGoOn("shop")).toBe(true);
  });
  it("a relay that goes to and fro between two dates, or round in a circle of three, adds no more days than there are dates", () => {
    for (const ring of [["2026-12-23", "2030-01-01"], ["2026-12-23", "2026-12-24", "2030-01-01"], ["2030-01-01", "2026-12-24", "2026-12-23"]]) {
      ls.clear(); take({ scope: "all", deny: ["camera"] }); for (let i = 0; i < 50; i++) for (const d of ring) onlineOn({ shop: d });
      expect(kept("shop")).toBeLessThanOrEqual(ring.length); expect(mayGoOn("shop")).toBe(false);
      let days: Days | undefined; for (let i = 0; i < 50; i++) for (const d of ring) days = counted(days, d, d, "erase:x"); // an erase waits by the same count
      expect(days!.n).toBeLessThanOrEqual(ring.length);
    }
  });
  it("what a person sees as today stays in their own time zone; only the count goes by world time", async () => {
    const zone = process.env.TZ, real = globalThis.fetch, at = "Wed, 23 Dec 2026 11:30:00 GMT"; vi.useFakeTimers({ toFake: ["Date"], now: Date.parse(at) });
    globalThis.fetch = (async () => new Response("{}", { headers: { date: at } })) as never;
    try {
      for (const [tz, today] of [["Pacific/Kiritimati", "2026-12-24"], ["Pacific/Pago_Pago", "2026-12-23"], ["Asia/Kolkata", "2026-12-23"]] as const) {
        process.env.TZ = tz; expect([tz, localDay(), await relayDay("https://relay.example")]).toEqual([tz, today, "2026-12-23"]);
        expect((fns.today.run as (a: object) => unknown)({})).toBe(today);
      }
    } finally { vi.useRealTimers(); globalThis.fetch = real; if (zone === undefined) delete process.env.TZ; else process.env.TZ = zone; }
  });
  it("where no relay tells the date (Nostr), this device's own counts, ten minutes apart at least; a relay that didn't answer counts none", () => { // before 23 December 2026 none counted there, so nobody could ever go on
    vi.useFakeTimers({ toFake: ["Date", "performance"] });
    try {
      take({ scope: "all", deny: ["camera"] }); vi.advanceTimersByTime(DAY); for (let i = 0; i < 60; i++) onlineOn({}); expect(kept("shop")).toBe(0);
      for (let i = 0; i < 60; i++) { vi.setSystemTime(1e12 + i * DAY); onlineOn({ shop: "" }); } expect(kept("shop"), "the clock moved on in one sitting").toBe(1);
      for (let i = 0; i < 28; i++) { vi.advanceTimersByTime(DAY); onlineOn({ shop: "" }); } expect(mayGoOn("shop")).toBe(false); vi.advanceTimersByTime(DAY); onlineOn({ shop: "" }); expect(mayGoOn("shop")).toBe(true);
    } finally { vi.useRealTimers(); }
  });
  const days = (n: number, from = 0) => { for (let i = 0; i < n; i++) { relayOn(from + i * DAY + 1); relayOn(from + i * DAY + 2); } };
  it("30 days on which the relay was reached, not 30 days offline; a word from the owner starts again, and brings back the limits of a person who had gone on", () => {
    take({ scope: "all", deny: ["camera"] });
    days(29);
    expect(mayGoOn("shop")).toBe(false);
    expect(() => goOn("shop")).toThrow();
    relayOn(400 * DAY); // a year offline is one more day, not a year
    expect(mayGoOn("shop")).toBe(true);
    expect(take({ scope: "all", deny: ["camera"] })).toBe(""); // a relay handing over the same text again is not a word from the owner
    expect(mayGoOn("shop")).toBe(true);
    heard("shop");
    expect(mayGoOn("shop")).toBe(false);
    days(30, 500 * DAY);
    goOn("shop");
    expect(permAllowed("camera")).toBe(true);
    expect([managedApps().has("till"), mayOpen("till"), permAllowed("camera", "till"), JSON.stringify(withoutManaged({ order: ["till", "diary"] }))], "the workspace's apps: usable, with their limits, and still not to be taken along").toEqual([true, true, false, '{"order":["diary"]}']);
    expect(take({ scope: "all", deny: ["camera"] }, { n: 99 })).toBe(""); expect(permAllowed("camera")).toBe(true); // kept; it counts with the owner's word it came in
    expect(heard("shop")).toBe(true); expect([permAllowed("camera"), mayGoOn("shop"), heard("shop")]).toEqual([false, false, false]);
    dropRules("shop");
    expect(take({ scope: "all", deny: ["camera"] }, { n: 99 })).toBe("");
  });
});

describe("managed apps stay out of the person's own things", () => {
  const lib = () => ({ order: ["diary", "till"], apps: { diary: 1, till: 2 }, data: { diary: { a: 1 }, till: { b: 1 } }, grants: { till: true }, signers: {}, locks: { stock: 1 }, folders: [{ name: "F", apps: ["diary", "stock"] }], workspaces: { shop: {}, home: {} }, revoked: ["x"] });
  it("nothing of a managed workspace is in the filtered library, and the rest is as it was", () => {
    take({ scope: "workspace" });
    const out = withoutManaged(lib());
    expect(JSON.stringify(out)).not.toMatch(/till|stock|shop/);
    expect(out).toEqual({ order: ["diary"], apps: { diary: 1 }, data: { diary: { a: 1 } }, grants: {}, signers: {}, locks: {}, folders: [{ name: "F", apps: ["diary"] }], workspaces: { home: {} }, revoked: ["x"] });
  });
  it("without rules nothing is filtered; with damaged rules it still is", () => {
    const all = lib();
    expect(withoutManaged(all)).toBe(all);
    ls.set("utopia:rules:shop", "{");
    expect(withoutManaged(lib()).order).toEqual(["diary"]);
  });
});

it("the three ready-made sets are valid limits", () => {
  expect(sets.map((s) => s.id)).toEqual(["kids", "counter", "staff"]);
  for (const s of sets) expect(take(s.limits as Limits, { n: 10 }), s.id).toBe("");
});
