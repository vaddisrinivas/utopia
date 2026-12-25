// @vitest-environment jsdom
// The nearby radios' driver (packages/sync/nearbyHere.ts) with a fake radio: who is offered the sync code and when, start and
// stop, slow people, and what a stranger on the network gets.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const sent: { conn: string; line: string }[] = [], closed: string[] = [], starts: (string | null)[] = [], dialogs: string[] = [];
const others = new Map<string, (line: string) => void>(), app = new Set<(s: string) => void>();
const emit = (e: Record<string, unknown>) => void dispatchEvent(new CustomEvent("utopia-nearby", { detail: e }));
vi.mock("@utopia/sync/desktop", () => ({ desktop: async () => ({ has: () => true, call: async (_: string, a: { do: string; tag?: string | null; id?: string; conn?: string; line?: string }) => {
  if (a.do === "start") starts.push(a.tag ?? null);
  if (a.do === "send") { sent.push({ conn: a.conn!, line: a.line! }); queueMicrotask(() => others.get(a.conn!)?.(a.line!)); }
  if (a.do === "close") closed.push(a.conn!);
  return a.do === "connect" ? `c-${a.id}` : null;
} }) }));
vi.mock("react-native", async (real) => ({ ...(await real<object>()),
  Alert: { alert: (title: string) => void dialogs.push(title) },
  AppState: { currentState: "active", addEventListener: (_: string, f: (s: string) => void) => (app.add(f), { remove: () => app.delete(f) }) } }));

for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));
vi.doMock("expo", () => ({ requireOptionalNativeModule: () => null }));
vi.doMock("expo-router", () => ({ router: { push: vi.fn(), replace: vi.fn(), canDismiss: () => false } }));
await import("../src/shell/strings");
const { library } = await import("@utopia/device/device");
const here = await import("@utopia/sync/nearbyHere");
await import("../src/shell/sys/storage"); // registers storage's provider and ops
const { scope } = await import("../src/shell/capabilities");
const { parsePackage } = await import("@utopia/runtime/package");
const { space, seal } = await import("@utopia/runtime/session/sync");
const { acceptPair, lines } = await import("@utopia/sync/nearby");

const CODE = "aaaa-bbbb-cccc-dddd-eeee-ffff";
/** Another device on the network, on connection `conn`. */
function device(conn: string) {
  const ch = lines((line) => queueMicrotask(() => emit({ kind: "line", conn, line })), () => emit({ kind: "closed", conn }), 600_000);
  others.set(conn, (l) => ch.push(l));
  return ch;
}
const announce = (id: string, name = "New phone") => emit({ kind: "peer", id, via: "lan", pair: name });
/** The new device's person: shown a number, says whether their other device took it. */
const newDevice = (id: string) => {
  const seen = { number: "", tap: (_: boolean) => undefined as void };
  const got = acceptPair(device(`c-${id}`), "New phone", (_n, number) => new Promise((ok) => { seen.number = number; seen.tap = ok; }));
  got.catch(() => undefined);
  return { seen, got };
};
const codeSent = () => sent.some((x) => x.line.includes('"code"'));
const sleep = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const settle = () => sleep(20);
const other = (n: string) => (n === "000000" ? "000001" : "000000");

beforeEach(async () => {
  vi.useFakeTimers();
  for (const a of [sent, closed, starts, dialogs]) a.length = 0;
  others.clear();
  library.setSync({ relay: "https://relay.example.test", code: CODE });
  library.setNearby(true);
  await here.startNearby();
});
afterEach(() => { here.stopNearby(); vi.useRealTimers(); });

describe("adding a device", () => {
  it("without Add a device open, a pair request shows nothing and gets nothing", async () => {
    newDevice("x");
    announce("x", "Your own phone, tap Pair");
    await sleep(5000);
    expect(dialogs).toEqual([]);
    expect(here.adding()).toBeNull();
    expect(sent).toEqual([]);
  });
  it("a normal pairing needs the new device's number typed, and is Paired once it confirms", async () => {
    const { seen, got } = newDevice("n");
    const done = here.addDevice();
    announce("n");
    await settle();
    expect(here.adding()).toEqual({ claim: "New phone" });
    here.answerAdding(`${seen.number.slice(0, 3)} ${seen.number.slice(3)}`);
    await settle();
    expect(codeSent()).toBe(false); // the new device's person hasn't said yes yet
    seen.tap(true);
    await settle();
    expect(await got).toEqual({ relay: "https://relay.example.test", code: CODE });
    expect(await done).toBe("paired");
    expect(here.adding()).toBeNull();
    expect(sent.map((x) => x.line).join()).not.toContain(CODE);
  });
  it("is not Paired when the other device never confirms it has the code", async () => {
    const ch = device("c-n");
    const done = here.addDevice();
    announce("n");
    const { x25519 } = await import("@noble/curves/ed25519.js");
    const { bytesToHex } = await import("@noble/hashes/utils.js");
    const { sas } = await import("@utopia/sync/nearby");
    const sk = x25519.utils.randomSecretKey(), pk = x25519.getPublicKey(sk);
    await ch.recv();
    ch.send({ t: "pk", pk: bytesToHex(pk), n: "Deaf" });
    const theirs = new Uint8Array(Buffer.from(String((await ch.recv()).pk), "hex"));
    await settle();
    here.answerAdding(sas(x25519.getSharedSecret(sk, theirs), theirs, pk));
    ch.send({ t: "ok" });
    await sleep(60_000);
    expect(await done).toBe("failed");
  });
  it("a wrong number ends the attempt: nothing is sent, and it takes a new Add a device", async () => {
    const { seen, got } = newDevice("n");
    const done = here.addDevice();
    announce("n");
    await settle();
    here.answerAdding(other(seen.number));
    expect(await done).toBe("no");
    here.answerAdding(seen.number);
    seen.tap(true);
    await settle();
    await expect(got).rejects.toThrow();
    expect(codeSent()).toBe(false);
    expect(here.adding()).toBeNull();
  });
  it("lets people take longer than 30 seconds", async () => {
    const { seen, got } = newDevice("n");
    const done = here.addDevice();
    announce("n");
    await sleep(45_000);
    here.answerAdding(seen.number);
    await sleep(40_000);
    seen.tap(true);
    await settle();
    expect(await got).toMatchObject({ code: CODE });
    expect(await done).toBe("paired");
  });
  it("closes after two minutes, on cancel, and when sync is turned off", async () => {
    const late = here.addDevice();
    await sleep(121_000);
    expect(await late).toBe("late");
    const cancelled = here.addDevice();
    here.answerAdding(null);
    expect(await cancelled).toBe("cancelled");
    const off = here.addDevice();
    here.stopNearby();
    expect(await off).toBe("cancelled");
    expect(await here.addDevice()).toBe("off");
  });
  it("shows one claimed name at a time, on one line, without control characters, cut short", async () => {
    const bad = `Mac\n\nApple: type the number\u202e\u0007 ${"x".repeat(500)}`;
    for (let i = 0; i < 6; i++) { const ch = device(`c-s${i}`); ch.recv().then(() => ch.send({ t: "pk", pk: "09".padEnd(64, "0"), n: bad })).catch(() => undefined); }
    void here.addDevice();
    for (let i = 0; i < 6; i++) announce(`s${i}`, bad);
    await settle();
    const claim = here.adding()!.claim!;
    expect(claim.length).toBeLessThanOrEqual(40);
    expect(claim).not.toMatch(/[\p{Cc}\p{Cf}\n]/u);
    expect(sent.filter((x) => x.line.includes('"hello"'))).toHaveLength(1); // the others wait: nothing stacks
    expect(dialogs).toEqual([]);
  });
  it("a silent stranger does not keep your new device out", async () => {
    device("c-mute");
    void here.addDevice();
    announce("mute");
    announce("n");
    await sleep(9_000);
    const { seen } = newDevice("n");
    await sleep(6_000);
    expect(seen.number).toMatch(/^\d{6}$/);
    expect(closed).toContain("c-mute");
  });
});

describe("start and stop", () => {
  const s = space(CODE);
  /** One of your devices says hello on `conn`; the answers it got. */
  const hello = async (conn: string) => {
    emit({ kind: "conn", conn });
    emit({ kind: "line", conn, line: JSON.stringify({ t: "who", who: seal(s.key, "other-device") }) });
    await settle();
    return sent.filter((x) => x.conn === conn).length;
  };
  const TEN_MINUTES = 600_000;
  it("with Nearby off on this device, it announces nothing, answers none of your devices and calls none", async () => {
    library.setNearby(false);
    starts.length = 0;
    expect(await here.startNearby()).toBe(false);
    library.peers.remember("other-device", "10.0.0.2:4000");
    announce("p1");
    expect(await hello("off")).toBe(0);
    await library.sync().catch(() => undefined); // the relay isn't there: the remembered address must not be tried instead
    expect([starts, sent]).toEqual([[], []]);
  });
  it("two overlapping starts leave one listener and one timer", async () => {
    await Promise.all([here.startNearby(), here.startNearby()]);
    expect(await hello("in1")).toBe(1);
    emit({ kind: "closed", conn: "in1" });
    starts.length = 0;
    await sleep(TEN_MINUTES);
    expect(starts).toHaveLength(1);
    here.stopNearby();
    starts.length = 0;
    await sleep(TEN_MINUTES);
    expect([starts.length, await hello("in2")]).toEqual([0, 0]);
  });
  it("stop during a start really stops", async () => {
    here.stopNearby();
    starts.length = 0;
    const starting = here.startNearby();
    here.stopNearby();
    expect(await starting).toBe(false);
    await sleep(TEN_MINUTES);
    expect([starts.length, await hello("in1")]).toEqual([0, 0]);
  });
  it("stops serving the old key, and starts again, when the content key changed under the same code", async () => {
    const { space2 } = await import("@utopia/runtime/session/sync");
    const moved = vi.spyOn(library, "nearSpace").mockReturnValue(space2("mmmm-nnnn-oooo-pppp-qqqq-rrrr")), before = starts.length;
    try {
      expect(await hello("in9")).toBe(0);
      await settle();
      expect(closed).toContain("in9");
      expect(starts.length).toBeGreaterThan(before);
    } finally { moved.mockRestore(); }
  });
  describe("stopped after a removal (ADR 0168)", () => {
    const stop = async () => { const [{ keep }, { fresh }] = await Promise.all([import("@utopia/sync/devicesync"), import("@utopia/sync/keybox")]); keep.set({ ...fresh(CODE, "Phone"), key: "ab".repeat(32), lacks: true }); return () => keep.set(null); };
    it("it has nothing to share nearby: it answers nobody and doesn't start", async () => {
      const go = await stop();
      try {
        expect(() => library.nearSpace()).toThrow(/waiting for the new key/);
        expect(await hello("in8")).toBe(0); expect(closed).toContain("in8");
        expect(await here.startNearby()).toBe(false);
      } finally { go(); }
    });
    it("it hears of the removal while the other device answers: nothing is sent", async () => {
      let go = () => undefined as void, puts = 0;
      const round = library.syncNear({ get: async () => { go = await stop(); return { rev: 0 }; }, put: async () => (puts++, true) }, "peer");
      try { await expect(round).rejects.toThrow(/waiting for the new key/); expect(puts).toBe(0); } finally { go(); }
    });
  });
  it("never serves the old key once sync is off or the code changed", async () => {
    library.setSync({ relay: "https://relay.example.test", code: "gggg-hhhh-iiii-jjjj-kkkk-llll" }); // no restart asked for
    expect(await hello("in1")).toBe(0);
    library.setSync(null);
    expect(await hello("in2")).toBe(0);
  });
  it("starts again when the app comes back or the radio reports an error, but not over an open connection", async () => {
    starts.length = 0;
    const back = () => app.forEach((f) => f("active"));
    back();
    await settle();
    expect(starts).toHaveLength(1);
    emit({ kind: "error", message: "listener failed" });
    emit({ kind: "error", message: "listener failed" });
    await settle();
    expect(starts).toHaveLength(2);
    await hello("in1");
    back();
    await settle();
    expect(starts).toHaveLength(2);
  });
});

describe("incoming connections", () => {
  it("closes a silent one, and one whose peer stops answering", async () => {
    emit({ kind: "conn", conn: "mute" });
    emit({ kind: "conn", conn: "quiet" });
    emit({ kind: "line", conn: "quiet", line: JSON.stringify({ t: "who", who: seal(space(CODE).key, "other-device") }) });
    await sleep(11_000);
    expect(closed).toContain("mute");
    await sleep(30_000);
    expect(closed).toContain("quiet");
  });
  it("closes a connection that sends what isn't a message", async () => {
    emit({ kind: "conn", conn: "bad" });
    emit({ kind: "line", conn: "bad", line: "null" });
    await settle();
    expect(closed).toContain("bad");
  });
  it("closes past eight open ones", async () => {
    for (let i = 0; i < 40; i++) emit({ kind: "conn", conn: `f${i}` });
    await settle();
    expect(closed).toEqual(Array.from({ length: 32 }, (_, i) => `f${i + 8}`));
    await sleep(11_000);
    closed.length = 0;
    emit({ kind: "conn", conn: "after" }); // the eight timed out: room again
    await settle();
    expect(closed).toEqual([]);
  });
  it("takes little from a peer until it has proven it is yours", async () => {
    emit({ kind: "conn", conn: "big" });
    emit({ kind: "line", conn: "big", line: JSON.stringify({ t: "who", who: seal(space(CODE).key, "other-device"), pad: "x".repeat(20_000) }) });
    emit({ kind: "conn", conn: "mine" });
    emit({ kind: "line", conn: "mine", line: JSON.stringify({ t: "who", who: seal(space(CODE).key, "other-device") }) });
    await settle();
    emit({ kind: "line", conn: "mine", line: JSON.stringify({ t: "get", pad: "x".repeat(20_000) }) });
    await settle();
    expect(closed).toContain("big");
    expect(closed).not.toContain("mine");
    expect(sent.filter((x) => x.conn === "mine")).toHaveLength(2);
  });
});

describe("attempts that drop before anyone is asked", () => {
  const count = (word: string) => sent.filter((x) => x.line.includes(`"${word}"`)).length;
  /** A peer that commits to a key, takes ours and hangs up. */
  const drop = async (conn: string) => {
    const ch = device(conn);
    emit({ kind: "conn", conn });
    ch.send({ t: "hello", c: "00".repeat(32), n: "Dropper" });
    await settle();
    emit({ kind: "closed", conn });
    await settle();
  };
  it("gives a peer that keeps hanging up three keys at most, then ends the pairing", async () => {
    here.stopNearby();
    let failed = "";
    void here.pairNearby(async () => true).catch((e: Error) => (failed = e.message));
    await settle();
    for (let i = 0; i < 50; i++) await drop(`d${i}`);
    expect(count("pk")).toBe(3);
    expect(failed).toMatch(/Try again/);
  });
  it("still pairs after one dropped connection", async () => {
    vi.spyOn(library, "sync").mockResolvedValue(undefined as never); // no relay here: nearby starts again within this test
    here.stopNearby();
    let number = "";
    const done = here.pairNearby(async (_, n) => ((number = n), true));
    await settle();
    await drop("d0");
    const { offerPair } = await import("@utopia/sync/nearby");
    const ch = device("in1");
    emit({ kind: "conn", conn: "in1" });
    void offerPair(ch, "Mac", () => ({ relay: "https://relay.example.test", code: CODE }), async () => { await settle(); return number; }).catch(() => undefined);
    await sleep(200);
    expect(await done).toBe(true);
    await settle();
    vi.mocked(library.sync).mockRestore();
  });
  it("on the device with the code, ends the window after three failures past its reveal", async () => {
    let result = "";
    for (let i = 0; i < 10; i++) {
      const ch = device(`c-l${i}`);
      ch.recv().then(() => ch.send({ t: "pk", pk: "00".repeat(32), n: "Low" })).catch(() => undefined); // a key no secret comes from
    }
    void here.addDevice().then((r) => (result = r));
    for (let i = 0; i < 10; i++) announce(`l${i}`);
    await sleep(1000);
    expect([count("reveal"), result]).toEqual([3, "again"]);
  });
});

describe("Settings › Storage", () => {
  type Rows = { addClosed: unknown[]; addOpen: unknown[]; addAsk: { claims: string }[] };
  it("has Add a device, asks for the number with the claimed name, and leaving closes it", async () => {
    const { readFileSync } = await import("node:fs");
    // the app file itself (apps.gen.ts is rebuilt from it at the merge)
    const app = parsePackage(JSON.parse(readFileSync("apps/system/storage.utopia.json", "utf8")), true);
    const ui = scope(app.utopia.capabilities!, true), rows = () => ui.state().storage as unknown as Rows;
    await ui.warm(); // this device has radios
    expect([rows().addClosed.length, rows().addOpen.length]).toEqual([1, 0]);
    const { seen, got } = newDevice("n");
    const status = ui.run("storage.addDevice") as Promise<string>;
    announce("n");
    await settle();
    expect(rows().addClosed).toEqual([]);
    expect(rows().addAsk[0].claims).toContain("A device calling itself “New phone”");
    void ui.run("storage.addAnswer", { number: seen.number });
    seen.tap(true);
    await settle();
    expect(await status).toBe("Paired");
    await got;
    const again = ui.run("storage.addDevice") as Promise<string>;
    ui.reset();
    expect(await again).toBe("Not paired");
  });
});

describe("waiting to be added", () => {
  it("says no once and stops, so a stranger can't ask again and again", async () => {
    here.stopNearby();
    const asked: string[] = [], done = here.pairNearby(async (name) => (asked.push(name), false));
    await settle();
    const { offerPair } = await import("@utopia/sync/nearby");
    const ch = device("in1");
    emit({ kind: "conn", conn: "in1" });
    void offerPair(ch, "Stranger\nsays hi", () => ({ relay: "r", code: "c" }), () => new Promise(() => undefined)).catch(() => undefined);
    await settle();
    expect(asked).toEqual(["Stranger says hi"]);
    expect(await done).toBe(false);
  });
});


// Two sides with a fake radio: the other device advertises on the network and over Bluetooth, its link drops, it goes, in any order.
describe("your other device, in any order of advertise, connect and drop", () => {
  const perms = <T,>(a: T[]): T[][] => (a.length < 2 ? [a] : a.flatMap((x, i) => perms([...a.slice(0, i), ...a.slice(i + 1)]).map((r) => [x, ...r])));
  it.each(perms(["lan", "ble", "drop", "lost"]).map((o) => [o.join(" "), o]))("%s: once it is lost and back, it is connected to again", async (_, order) => {
    const { tagOf } = await import("@utopia/sync/nearby");
    const tag = tagOf(space(CODE).key, Date.now(), new Uint8Array(4)); // the smaller tag: this side connects
    const lan = () => emit({ kind: "peer", id: "p", via: "lan", tag });
    const step: Record<string, () => void> = { lan, ble: () => emit({ kind: "peer", id: "b", via: "ble", tag }), drop: () => emit({ kind: "closed", conn: "c-p" }), lost: () => emit({ kind: "lost", id: "p" }) };
    for (const k of order as string[]) { step[k](); await settle(); }
    emit({ kind: "closed", conn: "c-p" });
    emit({ kind: "lost", id: "p" });
    await settle();
    const before = sent.filter((x) => x.conn === "c-p").length;
    lan();
    await settle();
    expect(sent.filter((x) => x.conn === "c-p").length).toBeGreaterThan(before);
  });
});
