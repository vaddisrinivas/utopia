// "Send through my relay" is offered only where the relay forwards: it says so on /health, and Settings → Connections asks.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), Platform: { OS: "web", select: (o: Record<string, unknown>) => o.web ?? o.default } }));
const secrets = vi.hoisted(() => new Map<string, string>());
vi.mock("@utopia/net/secrets", () => ({ secret: (n: string) => secrets.get(n) ?? "", setSecret: (n: string, v: string) => void (v ? secrets.set(n, v) : secrets.delete(n)) }));

const { connections } = await import("../src/shell/sys/connections");
const { setRelayOn } = await import("@utopia/runtime/connectors");

type Web = { sub: string; on: boolean; can: unknown[] };
const servers: { close(): void }[] = [];
const start = async (fwd?: string) => {
  process.env.RELAY_DIR = mkdtempSync(join(tmpdir(), "relay-fwd-"));
  if (fwd) process.env.RELAY_FWD = fwd;
  else delete process.env.RELAY_FWD;
  vi.resetModules();
  // @ts-expect-error tsx-only script path
  const { relay } = await import("../scripts/relay.mts");
  await new Promise<void>((r) => relay.listen(0, r));
  servers.push(relay);
  return `http://127.0.0.1:${(relay.address() as { port: number }).port}`;
};
const screen = async (relay: string) => {
  secrets.set("sync", JSON.stringify({ relay, code: "x" }));
  await connections.warm!();
  const state = connections.state!() as { web: Web[]; list: unknown[]; adding: unknown[] };
  expect(state).toMatchObject({ list: [], adding: [] }); // the rest of the screen is still there
  return state.web[0];
};
let on = "", off = "";
beforeAll(async () => {
  const ls = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (k: string) => ls.get(k) ?? null, setItem: (k: string, v: string) => void ls.set(k, v), removeItem: (k: string) => void ls.delete(k) });
  off = await start(); // as it comes: nothing built in, so it forwards nothing
  on = await start("on");
});
afterAll(() => (servers.forEach((s) => s.close()), vi.unstubAllGlobals()));

describe("Send through my relay", () => {
  it("the relay says on /health whether it forwards", async () => {
    expect(await (await fetch(`${off}/health`)).json()).toEqual({ ok: true });
    expect(await (await fetch(`${on}/health`)).json()).toEqual({ ok: true, fwd: true });
  });
  it("is offered where the relay forwards; elsewhere one sentence says what to set", async () => {
    expect((await screen(on)).can).toHaveLength(1);
    const no = await screen(off);
    expect([no.can.length, no.sub]).toEqual([0, "This relay doesn’t pass calls on: its owner has to start it with RELAY_FWD=on."]);
    expect((await screen("")).can).toHaveLength(0);
  });
  it("a switch already on can still be turned off", async () => {
    setRelayOn(true);
    expect((await screen(off)).can).toHaveLength(1);
  });
});
