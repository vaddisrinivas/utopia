// The shared test setup refuses every address that isn't this Mac.
import { createServer, get } from "node:http";
import { get as gets } from "node:https";
import { connect, type AddressInfo } from "node:net";
import { connect as tls } from "node:tls";
import { expect, it, vi } from "vitest";

const OUT = "relay.example.com", said = new RegExp(`A test tried to reach ${OUT.replaceAll(".", "\\.")}:\\d+`);
const failed = (e: unknown): string => (e instanceof Error ? `${e.message} ${failed(e.cause)}` : "");
/** What a call that throws, rejects or tells its "error" listener said. */
const problem = (open: () => { on(e: "error", f: (e: Error) => void): unknown }) => new Promise<string>((done) => { try { open().on("error", (e) => done(e.message)); } catch (e) { done(failed(e)); } });

it("fetch, WebSocket, http, https, net and tls to another machine are refused, and the address is named", async () => {
  const err = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
  try {
    expect(failed(await fetch(`https://${OUT}/x`).catch((e) => e))).toMatch(said);
    expect(await problem(() => get(`http://${OUT}/`))).toMatch(said);
    expect(await problem(() => gets(`https://${OUT}/`))).toMatch(said);
    expect(await problem(() => connect(443, OUT))).toMatch(said);
    expect(await problem(() => tls({ host: OUT, port: 443 }))).toMatch(said);
    expect(await problem(() => connect(443, "93.184.215.14"))).toMatch(/93\.184\.215\.14:443/);
    err.mockClear();
    await new Promise<void>((done) => { new WebSocket(`wss://${OUT}`).onerror = () => done(); });
    expect(String(err.mock.calls[0]?.[0])).toMatch(said);
  } finally { err.mockRestore(); }
});
it("this Mac is reached as before", async () => {
  const s = createServer((_, r) => r.end("here")).listen(0, "127.0.0.1");
  await new Promise((r) => s.once("listening", r));
  const { port } = s.address() as AddressInfo;
  try { for (const h of ["localhost", "127.0.0.1"]) expect(await (await fetch(`http://${h}:${port}`)).text()).toBe("here"); } finally { s.close(); }
});
