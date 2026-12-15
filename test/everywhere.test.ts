// Your devices hold the same secrets and connector settings (vault.ts), sync through public Nostr relays (nostr.ts), and take
// your own Google client JSON (drive.ts). docs/design/everywhere.md
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Event, Filter } from "nostr-tools";
import { newCode, seal, space, type Vault } from "../packages/sync/sync";
import { mergeSnapshots, syncOnce } from "./folderRound";
import { vaultIn, vaultOut } from "../packages/sync/vault";
import { nostrIo, type Pool } from "../packages/sync/nostr";
import { myGoogleClient, parseGoogleClient, setGoogleClient } from "../packages/sync/drive";
import { secret, setSecret } from "../packages/native/secrets";

// Secrets follow `device(n)`: a stand-in keeping them in that device's storage (the real web one keeps them in memory or sealed).
vi.mock("../packages/native/secrets", () => ({ secret: (n: string) => globalThis.localStorage.getItem(`utopia:${n}`) ?? "", setSecret: (n: string, v: string) => (v ? globalThis.localStorage.setItem(`utopia:${n}`, v) : globalThis.localStorage.removeItem(`utopia:${n}`)) }));

/** One device's storage: swap `device(n)` to act as another device. */
const stores = new Map<string, Map<string, string>>();
const device = (n: string) => {
  const m = stores.get(n) ?? new Map<string, string>();
  stores.set(n, m);
  vi.stubGlobal("localStorage", { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) });
};
beforeEach(() => stores.clear());

describe("vault", () => {
  const key = space(newCode()).key;

  it("carries secrets and settings, sealed, to another device", () => {
    device("phone");
    setSecret("key", "sk-ant-secret");
    localStorage.setItem("utopia:ai-url", "https://my.ai/v1");
    setSecret("sync", '{"relay":"nostr","code":"x"}');
    const v = vaultOut(key);
    expect(Object.keys(v).sort()).toEqual(["l:utopia:ai-url", "s:key"]); // never the sync code itself
    expect(JSON.stringify(v)).not.toContain("sk-ant-secret");
    device("mac");
    vaultIn(v, key);
    expect(secret("key")).toBe("sk-ant-secret");
    expect(localStorage.getItem("utopia:ai-url")).toBe("https://my.ai/v1");
  });

  it("MCP servers you added, and their tokens, ride the vault", () => {
    device("phone");
    localStorage.setItem("utopia:mcpServers", '[{"id":"mcp-mine","name":"Mine","transport":"mcp","base":"https://mcp.example.com/mcp","auth":{"type":"bearer"},"ops":{}}]');
    setSecret("conn", '{"mcp-mine":{"token":"t"}}');
    const v = vaultOut(key);
    expect(Object.keys(v)).toContain("l:utopia:mcpServers");
    device("mac");
    vaultIn(v, key);
    expect(JSON.parse(localStorage.getItem("utopia:mcpServers")!)[0].id).toBe("mcp-mine");
    expect(JSON.parse(secret("conn"))["mcp-mine"]).toEqual({ token: "t" });
  });

  it("an unchanged vault is the same bytes, so nothing is pushed again", () => {
    device("phone");
    setSecret("conn", '{"notion":{"token":"t"}}');
    expect(vaultOut(key)).toEqual(vaultOut(key));
  });

  it("the newer change wins per entry, and a removal travels", async () => {
    device("phone");
    setSecret("key", "old");
    setSecret("dav", "dav-pass");
    const first = vaultOut(key);
    device("mac");
    vaultIn(first, key);
    await new Promise((r) => setTimeout(r, 5));
    setSecret("key", "new-on-mac");
    const mac = vaultOut(key);
    device("phone");
    await new Promise((r) => setTimeout(r, 5));
    setSecret("dav", "");
    const phone = vaultOut(key);
    const merged = (mergeSnapshots({}, { vault: phone }, { vault: mac }) as { vault: Vault }).vault;
    expect(merged).toEqual(mergeSnapshots({}, { vault: mac }, { vault: phone }) && (mergeSnapshots({}, { vault: mac }, { vault: phone }) as { vault: Vault }).vault); // both devices agree
    vaultIn(merged, key);
    expect(secret("key")).toBe("new-on-mac");
    expect(secret("dav")).toBe("");
  });

  it("joining your devices: what they hold wins over what this one had under its own code", () => {
    device("phone");
    setSecret("key", "phone-key");
    const shared = vaultOut(key);
    device("tablet");
    const own = space(newCode()).key;
    setSecret("key", "tablet-key");
    setSecret("hook", "tablet-only");
    vaultOut(own); // the tablet's first code
    const rejoined = vaultOut(key); // it scanned the phone's code
    expect(rejoined["s:key"].at).toBe(0);
    vaultIn((mergeSnapshots({}, { vault: rejoined }, { vault: shared }) as { vault: Vault }).vault, key);
    expect(secret("key")).toBe("phone-key");
    expect(secret("hook")).toBe("tablet-only"); // and the tablet's own still travels
    expect(vaultOut(key)["s:hook"]).toBeTruthy();
  });

  it("another code's vault is ignored", () => {
    device("phone");
    setSecret("key", "mine");
    const v = vaultOut(key);
    device("stranger");
    vaultIn(v, space(newCode()).key);
    expect(secret("key")).toBe("");
  });
});

/** Public Nostr relays in memory: replaceable events (kind 30078 per author + d), signatures as given. */
const relays = () => {
  const ev = new Map<string, Event>(), d = (e: Event) => e.tags.find((t) => t[0] === "d")?.[1];
  let drop = (_e: Event) => false;
  const pool: Pool = {
    querySync: async (_r: string[], f: Filter) => [...ev.values()].filter((e) => f.authors!.includes(e.pubkey) && f["#d"]!.includes(d(e)!)),
    publish: (r: string[], e: Event) => r.map(async () => {
      if (drop(e)) return "dropped";
      const k = `${e.pubkey}:${d(e)}`, was = ev.get(k);
      if (!was || was.created_at <= e.created_at) ev.set(k, e);
      return "ok";
    }),
  } as Pool;
  return { pool, ev, setDrop: (f: (e: Event) => boolean) => (drop = f) };
};

describe("nostr mailbox", () => {
  const s = space(newCode());

  it("round-trips a blob, and a large one in parts", async () => {
    const { pool, ev } = relays(), io = nostrIo("nostr", s, pool, 0);
    expect(await io.get()).toEqual({ rev: 0 });
    expect(await io.put(0, "ab".repeat(10))).toBe(true);
    expect(await io.get()).toEqual({ rev: 1, blob: "ab".repeat(10) });
    const big = "cd".repeat(100_000);
    expect(await io.put(1, big)).toBe(true);
    expect(await io.get()).toEqual({ rev: 2, blob: big });
    expect(ev.size).toBeGreaterThan(3); // the head plus parts
    expect([...ev.values()].every((e) => !e.content.includes("cdcd"))).toBe(true); // base64, not hex
  });

  it("reading the copy that stands puts it back on every relay, at most once a day", async () => {
    device("republish");
    const { pool } = relays(), puts: Event[] = [], put = pool.publish.bind(pool);
    const io = nostrIo("nostr", s, pool, 0);
    await io.put(0, "ab".repeat(10));
    pool.publish = ((r: string[], e: Event) => (puts.push(e), put(r, e))) as Pool["publish"];
    await io.get();
    expect(puts.length).toBe(1); // the head, to every relay in the list
    expect(JSON.parse(puts[0].content).rev).toBe(1);
    await io.get();
    expect(puts.length).toBe(1); // not again within the day
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 2 * 864e5 });
    await io.get();
    vi.useRealTimers();
    expect(puts.length).toBe(2);
  });

  it("syncs two devices' snapshots end to end, encrypted", async () => {
    const { pool, ev } = relays();
    const a = await syncOnce(nostrIo("nostr", s, pool, 0), "", {}, { data: { notes: { t: "from phone" } } }, s);
    const b = await syncOnce(nostrIo("nostr", s, pool, 0), "", {}, { data: { food: { t: "from mac" } } }, s);
    expect(b).toMatchObject({ data: { notes: { t: "from phone" }, food: { t: "from mac" } } });
    expect(a).toBeTruthy();
    expect(JSON.stringify([...ev.values()])).not.toContain("from phone");
  });

  it("a write that loses to another device's counts as a collision", async () => {
    const { pool } = relays(), one = nostrIo("nostr", s, pool, 0), two = nostrIo("nostr", s, pool, 0);
    expect(await one.put(0, "aa")).toBe(true);
    expect(await two.put(1, "bb")).toBe(true);
    expect(await one.put(1, "cc")).toBe(false); // rev 2 is taken
  });

  it("a write overtaken at the same revision is flagged, and merges without losing either side", async () => {
    const { pool } = relays();
    device("A");
    expect(await nostrIo("nostr", s, pool, 0).put(0, "aa")).toBe(true);
    device("B"); // didn't see A's write yet: relays without compare-and-swap let it replace A's
    expect(await nostrIo("nostr", s, { ...pool, querySync: async () => [] } as Pool, 0).put(0, "bb")).toBe(true);
    device("A");
    expect(await nostrIo("nostr", s, pool, 0).get()).toEqual({ rev: 1, blob: "bb", fork: true });
    const list = (...ids: number[]) => ({ data: { notes: { items: ids.map((id) => ({ id })) } } });
    const theirs = list(2); // B's write, without A's item 1
    const io = { get: async () => ({ rev: 1, blob: seal(s.key, theirs, s.id, 1), fork: true }), put: async () => true };
    expect(await syncOnce(io, "", list(1), list(1), s)).toMatchObject({ data: { notes: { items: expect.arrayContaining([{ id: 1 }, { id: 2 }]) } } });
  });

  it("a head whose parts haven't arrived reads as not ready, not as empty", async () => {
    const { pool, setDrop } = relays(), io = nostrIo("nostr", s, pool, 0);
    setDrop((e) => /:\d+:1$/.test(e.tags[0][1]));
    await io.put(0, "ef".repeat(100_000));
    await expect(io.get()).rejects.toThrow(/hasn't reached/);
  });

  it("relays see neither the space id's key nor who you are", async () => {
    const { pool, ev } = relays();
    await nostrIo("nostr", s, pool, 0).put(0, "aa");
    const e = [...ev.values()][0];
    expect(e.kind).toBe(30078);
    expect(e.tags).toEqual([["d", s.id]]);
    expect(e.content).not.toContain(Buffer.from(s.key).toString("hex"));
  });
});

describe("your Google client JSON", () => {
  it("takes a web or installed client", () => {
    expect(parseGoogleClient('{"web":{"client_id":"1-a.apps.googleusercontent.com","project_id":"p"}}')).toEqual({ client_id: "1-a.apps.googleusercontent.com", type: "web" });
    expect(parseGoogleClient('{"installed":{"client_id":"2-b.apps.googleusercontent.com","client_secret":"GOCSPX-x"}}')).toEqual({ client_id: "2-b.apps.googleusercontent.com", client_secret: "GOCSPX-x", type: "installed" });
  });
  it("takes a bare id (iOS and Android clients have no JSON) and keeps one client per kind", () => {
    expect(parseGoogleClient("3-c.apps.googleusercontent.com", true)).toEqual({ client_id: "3-c.apps.googleusercontent.com", type: "installed" });
    expect(parseGoogleClient(" 4-d.apps.googleusercontent.com ", false)).toEqual({ client_id: "4-d.apps.googleusercontent.com", type: "web" });
    setGoogleClient({ client_id: "1-a.apps.googleusercontent.com", type: "web" });
    setGoogleClient({ client_id: "3-c.apps.googleusercontent.com", type: "installed" });
    expect(myGoogleClient()?.client_id).toBe("1-a.apps.googleusercontent.com"); // tests run as the web
    expect(JSON.parse(secret("google")).installed.client_id).toBe("3-c.apps.googleusercontent.com");
    setGoogleClient(null);
    expect(myGoogleClient()).toBeNull();
    expect(Object.keys(JSON.parse(secret("google")))).toEqual(["installed"]);
    setSecret("google", JSON.stringify({ client_id: "1-a.apps.googleusercontent.com", type: "web" })); // an older single client
    expect(myGoogleClient()?.client_id).toBe("1-a.apps.googleusercontent.com");
    setSecret("google", "");
  });
  it("says what's wrong with anything else", () => {
    expect(() => parseGoogleClient("not json")).toThrow(/Google Cloud/);
    expect(() => parseGoogleClient('{"web":{"client_id":"nope"}}')).toThrow(/client id/);
  });
});
