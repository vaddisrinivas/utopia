// @no-shell
// L21 acceptance (ADR 0068): connectors are signed packages; installing one adds it; no client id ships in a package.
import { afterEach, describe, expect, it } from "vitest";
import { ed25519 } from "@noble/curves/ed25519.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js";
import { signManifest } from "@utopia/runtime/package";
import { BUILT_INS as CONNECTORS } from "@utopia/runtime/builtins";
import { clientIdFor, installConnector, removeConnector } from "@utopia/runtime/connectorPlugin";

const sk = ed25519.utils.randomSecretKey();
const pack = (c: object, over: object = {}) => {
  const text = JSON.stringify(c), files = { "connector.json": text };
  const m = signManifest({ id: "acme.todoist", kind: "connector", version: "1.0.0", pluginApi: 1, entry: "connector.json", files: [{ path: "connector.json", sha256: bytesToHex(sha256(utf8ToBytes(text))), size: utf8ToBytes(text).length }], ...over }, sk);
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
  it("signing in needs your own pasted client id, optional otherwise", () => {
    const { m, files } = pack(oauth("ask"));
    installConnector(m, files);
    expect(() => clientIdFor(CONNECTORS.todoist)).toThrow(/Paste your own/);
    expect(clientIdFor(CONNECTORS.todoist, " mine ")).toBe("mine");
  });
  it("a newer plugin API says update Utopia", () => {
    const n = pack(def, { pluginApi: 2 });
    expect(installConnector(n.m, n.files)).toMatch(/update Utopia/);
  });
});
