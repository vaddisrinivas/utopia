// @no-shell
// The relay's push records (scripts/relay.mts): a device that registers again while a push is being sent keeps its new registration, and stored records count toward the relay's limits after a restart.
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const mid = vi.hoisted(() => ({ run: async () => undefined as unknown }));
vi.mock("@utopia/net/push", async (orig) => ({ ...(await orig<object>()), deliver: async (dev: { subs: { token: string }[] }) => { await mid.run(); return { device: { ...dev, subs: dev.subs.filter((s) => s.token !== "dead") }, sent: 1, pruned: 1 }; } }));
const dir = mkdtempSync(join(tmpdir(), "relay-push-")), id = "a".repeat(64), other = "b".repeat(64), lock = "c".repeat(64), file = join(dir, "push", `${id}.json`), sub = (token: string) => ({ kind: "fcm", token });
mkdirSync(join(dir, "push"));
writeFileSync(join(dir, "push", `${other}.json`), JSON.stringify({ lock, dev: { subs: [sub("x")] } })); // from before the restart
process.env.RELAY_DIR = dir;
process.env.RELAY_MAX_SPACES = "2";
// @ts-expect-error tsx-only script path
const { relay } = await import("../scripts/relay.mts");
let base = "";
beforeAll(async () => { await new Promise<void>((r) => relay.listen(0, "127.0.0.1", r)); base = `http://127.0.0.1:${(relay.address() as { port: number }).port}`; });
afterAll(() => new Promise<void>((r) => relay.close(() => r())));
const send = (method: string, path: string, body: unknown) => fetch(base + path, { method, body: JSON.stringify(body), headers: { "content-type": "application/json" } });

it("a registration made during a send is kept; only the dead subscription goes", async () => {
  expect((await send("PUT", `/push/${id}`, { lock, subs: [sub("dead"), sub("old")] })).status).toBe(200);
  mid.run = () => send("PUT", `/push/${id}`, { lock, subs: [sub("dead"), sub("old"), sub("new")] });
  expect((await send("POST", `/push/${id}`, { box: "ab".repeat(60) })).status).toBe(200);
  expect(JSON.parse(readFileSync(file, "utf8")).dev.subs).toEqual([sub("old"), sub("new")]);
});
it("records already on disk count toward the limit", async () => {
  expect((await send("PUT", `/push/${"d".repeat(64)}`, { lock, subs: [sub("y")] })).status).toBe(507);
});
