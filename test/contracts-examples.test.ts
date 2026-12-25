// The contract examples of a shared space are made by the real code: the library on a loopback relay, a storage per device.
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import { read } from "@utopia/runtime/session/invite";
import { docOf } from "@utopia/runtime/session/session";
import { askInvite, shareText } from "@utopia/runtime/session/shared";
import { sessionDoc, sessionInvite, shareMembers } from "../contracts/schemas";
import { keygen, keyOf } from "@utopia/spec/sign";
import { parseV1 } from "./support/v1";
vi.mock("@utopia/util/switches.json", () => import("./support/switchesOn")); // these features may ship switched off

vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), Platform: { OS: "web" }, Alert: {}, AppState: {}, Linking: {}, Share: {} }));
vi.mock("@utopia/net/secrets", () => ({ secret: (n: string) => globalThis.localStorage.getItem(`utopia:${n}`) ?? "", setSecret: (n: string, v: string) => (v ? globalThis.localStorage.setItem(`utopia:${n}`, v) : globalThis.localStorage.removeItem(`utopia:${n}`)) }));
const mine = { list: {} as Record<string, string[]>, key: {} as Record<string, string>, me: "" }; // which devices each device has on its list
vi.mock("@utopia/sync/devicesync", async (orig) => ({ ...(await orig<object>()), passRoots: () => mine.list[mine.me] ?? [], passSigner: () => mine.key[mine.me] ?? null }));
const disks = new Map<string, Map<string, string>>();
let store = new Map<string, string>();
const on = (d: string) => { mine.me = d; return (store = disks.get(d) ?? disks.set(d, new Map()).get(d)!); };
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, String(v)), removeItem: (k: string) => void store.delete(k), clear: () => store.clear(), key: (i: number) => [...store.keys()][i] ?? null, get length() { return store.size; } } });
vi.setConfig({ testTimeout: 90_000 }); // the machine runs these at the lowest priority
const { library } = await import("@utopia/device/device");
const { door, REFUSE_FOR } = await import("@utopia/device/shareDoor");
const { everyShare } = await import("@utopia/device/shareRounds");
library.syncSoon = (() => undefined) as never;

const make = (id: string) => parseV1({ name: id, description: "d", utopia: { v: 1, id }, messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: "https://utopia.dev/catalog/v1", dataModel: { items: [] }, components: [{ id: "root", component: "Text", text: "x" }] } }] });
const put = (id: string, ...text: string[]) => { if (!library.get(id)) library.install(make(id)); library.save(id, { items: text.map((t) => ({ id: t, text: t })) }); };
let relay = "", n = 0, server: { close(): void };
beforeAll(async () => {
  process.env.RELAY_DIR = mkdtempSync(join(tmpdir(), "relay-own-"));
  process.env.RELAY_RATE = "100000";
  // @ts-expect-error tsx-only script path
  const { relay: r } = await import("../scripts/relay.mts");
  await new Promise<void>((ok) => r.listen(0, ok));
  relay = `http://127.0.0.1:${(r.address() as { port: number }).port}`;
  server = r;
});
afterAll(() => server.close());
const go = async (...ds: string[]) => { for (const d of ds) { on(d); await everyShare(); } };
const share = (id = "notes") => library.shareOf(id)!;
/** Asha's phone shares notes; Ben and Cara may edit. */
async function three() {
  const a = `phone${++n}`, b = `ben${n}`, c = `cara${n}`;
  on(a); put("notes", "one"); await library.share("notes", relay, "Asha"); const text = shareText(share());
  const ids: string[] = [];
  for (const [d, name] of [[b, "Ben"], [c, "Cara"]]) { on(d); await library.join(text, name); ids.push(share().me); }
  await go(a); for (const m of ids) await library.admit("notes", m, "editor");
  await go(a, b, c, b, c);
  return { a, b, c, ben: ids[0], cara: ids[1] };
}

type Doc = Record<string, unknown>;
/** Field paths, with a member's id as `*`: what stays the same from one run to the next. */
const fields = (x: unknown, at = ""): string[] => (x && typeof x === "object" ? Object.entries(x).flatMap(([k, v]) => fields(v, `${at}.${Array.isArray(x) || /^[0-9a-f]{16}$/.test(k) ? "*" : k}`)) : [at]);
// A scan for keys must not take a throwaway one for real: the same length and shape, one letter per value.
const seen = new Map<string, string>();
const madeUp = (v: string) => seen.get(v) ?? seen.set(v, v.replace(/[0-9a-f]/g, "abcdef"[seen.size % 6]!)).get(v)!;
const example = (id: string) => `contracts/goldens/${id}.json`;

it("the examples of the roster, the session document and the invite are what the app writes (UPDATE_EXAMPLES=1 makes them again)", async () => {
  const phone = "phone", tablet = "tablet", ben = "ben", cara = "cara", [kp, kt] = [keygen(), keygen()];
  Object.assign(mine.key, { [phone]: kp.secret, [tablet]: kt.secret }); Object.assign(mine.list, { [phone]: [kp.key, kt.key], [tablet]: [kp.key, kt.key] });
  on(phone); put("notes", "Milk"); await library.share("notes", relay, "Asha"); const link = shareText(share()), ids: string[] = [];
  for (const [d, name] of [[ben, "Ben"], [cara, "Cara"]]) { on(d); await library.join(link, name); ids.push(share().me); }
  await go(phone); await library.admit("notes", ids[0]!, "editor"); await library.admit("notes", ids[1]!, "viewer");
  await go(phone, ben, cara, ben, cara);
  on(phone); await door.standIn("notes", ids[0]!); await door.offer("notes", ids[0]!); await go(phone, ben);
  on(phone); const part = library.sharedBase("notes"), c = share();
  const made: [string, z.ZodType, Doc][] = [
    ["data.share-members/1.2.0/roster", shareMembers, part.members as Doc],
    ["session.doc/1.1.0/list", sessionDoc, docOf(c, part) as Doc],
    ["session.invite/1.1.0/list", sessionInvite, { ...read(askInvite(c).text), relay: "https://relay.example.com" } as Doc],
  ];
  for (const [id, schema, doc] of made) {
    const json = JSON.stringify(doc, null, 1).replaceAll(relay, "https://relay.example.com")
      .replace(/(?<![0-9a-f])(?:[0-9a-f]{32,}|[0-9a-f]{4}(?:-[0-9a-f]{4})+)(?![0-9a-f])/g, madeUp);
    expect(schema.safeParse(JSON.parse(json)).error?.issues, id).toBeUndefined();
    if (process.env.UPDATE_EXAMPLES) writeFileSync(example(id), `${json}\n`);
    expect([...new Set(fields(JSON.parse(readFileSync(example(id), "utf8"))))].sort(), id).toEqual([...new Set(fields(JSON.parse(json)))].sort());
  }
});
