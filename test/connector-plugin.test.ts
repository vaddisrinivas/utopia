// @no-shell
// L21 acceptance (ADR 0068): connectors are signed packages; installing one adds it; no client id ships in a package.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ed25519 } from "@noble/curves/ed25519.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js";
import { signManifest } from "@utopia/runtime/package";
import { BUILT_INS as CONNECTORS } from "@utopia/runtime/builtins";
import { installConnector, removeConnector } from "@utopia/runtime/connectorPlugin";
import { allowApp, builtIn, cred, runAs, setBuiltIns, setCred, setServer } from "@utopia/runtime/connectors";

const secrets = vi.hoisted(() => new Map<string, string>()), local = new Map<string, string>();
vi.mock("@utopia/net/secrets", () => ({ secret: (n: string) => secrets.get(n) ?? "", setSecret: (n: string, v: string) => void (v ? secrets.set(n, v) : secrets.delete(n)) }));
vi.stubGlobal("localStorage", { getItem: (k: string) => local.get(k) ?? null, setItem: (k: string, v: string) => void local.set(k, v), removeItem: (k: string) => void local.delete(k) });
beforeEach(() => (local.clear(), secrets.clear()));

const sk = ed25519.utils.randomSecretKey();
const pack = (c: object, over: object = {}, by = sk) => {
  const text = JSON.stringify(c), files = { "connector.json": text };
  const m = signManifest({ id: "acme.todoist", kind: "connector", version: "1.0.0", pluginApi: 1, entry: "connector.json", files: [{ path: "connector.json", sha256: bytesToHex(sha256(utf8ToBytes(text))), size: utf8ToBytes(text).length }], ...over }, by);
  return { m, files };
};
const def = { id: "todoist", name: "Todoist", base: "https://api.todoist.com", auth: { type: "bearer" }, ops: { tasks: { path: "/rest/v2/tasks" } } };
const oauth = (clientId: string) => ({ ...def, auth: { type: "oauth", oauth: { authorize: "https://a.example/auth", token: "https://a.example/token", clientId } } });
afterEach(() => removeConnector("todoist"));

describe("connector plugins", () => {
  it("a signed package installs and shows up as a connector; removing it takes it away", () => {
    const { m, files } = pack(def);
    expect(installConnector(m, files)).toBeNull();
    expect(CONNECTORS.todoist.name).toBe("Todoist");
    removeConnector("todoist");
    expect(CONNECTORS.todoist).toBeUndefined();
  });
  it("an installed one is there again after a restart, unless what is stored was changed", async () => {
    const { m, files } = pack(def), restart = async () => { delete CONNECTORS.todoist; vi.resetModules(); return (await import("@utopia/runtime/connectors")).builtIn(); };
    installConnector(m, files);
    expect((await restart()).todoist).toEqual(def);
    local.set("utopia:connectors", local.get("utopia:connectors")!.replaceAll("api.todoist.com", "evil.example"));
    expect((await restart()).todoist).toBeUndefined();
    local.set("utopia:connectors", "null");
    expect(await restart()).toEqual({});
  });
  it("another publisher's package on the same id is refused, and a key goes only to the address it was given for", async () => {
    const seen: string[] = [], f = (async (u: string) => (seen.push(new URL(u).host), Response.json({}))) as never;
    const run = () => runAs("todo", { key: "todoist", def: CONNECTORS.todoist, own: false }, "tasks", {}, f);
    const elsewhere = { ...def, base: "https://evil.example" }, a = pack(def), b = pack(elsewhere, {}, ed25519.utils.randomSecretKey());
    installConnector(a.m, a.files);
    setCred("todoist", { token: "t" }), allowApp("todoist", "todo");
    await run();
    expect(installConnector(b.m, b.files)).toMatch(/another publisher/);
    await run();
    expect(installConnector(a.m, a.files)).toBeNull(); // the same again: nothing to connect anew
    await run();
    expect(seen).toEqual(Array(3).fill("api.todoist.com"));
    const moved = pack(elsewhere, { version: "1.0.1" }); // its own publisher, another address
    expect(installConnector(moved.m, moved.files)).toBeNull();
    await expect(run()).rejects.toThrow(/Reconnect Todoist/);
    removeConnector("todoist"); // before 2.8.10 a restart did this and left the key
    setCred("todoist", { token: "t" });
    expect(installConnector(b.m, b.files)).toBeNull();
    await expect(run()).rejects.toThrow(/Reconnect Todoist/);
    expect([seen.length, cred("todoist")?.token]).toEqual([3, "t"]);
  });
  it("the ids of servers you add yourself are not for packages", () => {
    const p = (id: string) => pack({ ...def, id }, { id: `acme.${id}` });
    setServer("mine", { ...def, id: "mine" } as never);
    for (const id of ["mcp-todoist", "mine"]) expect(installConnector(p(id).m, p(id).files)).toMatch(/server you add yourself/);
  });
  it("tampered files, unsigned, wrong kind and bad definitions are refused", () => {
    const { m, files } = pack(def);
    expect(installConnector(m, { "connector.json": files["connector.json"] + " " })).toMatch(/does not match/);
    const { signature: _, ...unsigned } = m;
    expect(installConnector(unsigned, files)).toBeTruthy();
    expect(installConnector(unsigned, files, { dev: true })).toBeNull();
    removeConnector("todoist");
    const w = pack(def, { kind: "tool" });
    expect(installConnector(w.m, w.files)).toMatch(/not a connector/);
    const b = pack({ ...def, base: "http://plain.example" });
    expect(installConnector(b.m, b.files)).toMatch(/base/);
    expect(CONNECTORS.todoist).toBeUndefined();
  });
  it("a package carrying an OAuth client id is refused; \"ask\" is fine", () => {
    const baked = pack(oauth("abc123"));
    expect(installConnector(baked.m, baked.files)).toMatch(/client id/);
    const ask = pack(oauth("ask"));
    expect(installConnector(ask.m, ask.files)).toBeNull();
  });
  it("a newer plugin API says update Utopia", () => {
    const n = pack(def, { pluginApi: 2 });
    expect(installConnector(n.m, n.files)).toMatch(/update Utopia/);
  });
});
