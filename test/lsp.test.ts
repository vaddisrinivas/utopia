import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { complete, definition, diagnostics, hover, open } from "../packages/spec/src/lsp";

const jobs = readFileSync("apps/client-jobs.utopia.json", "utf8");
const at = (text: string, needle: string, k = 1) => { const i = text.indexOf(needle) + k, before = text.slice(0, i).split("\n"); return { line: before.length - 1, character: before.at(-1)!.length }; };

describe("app-file language server (U071)", () => {
  it("a valid app has no errors", async () => expect((await diagnostics(open(jobs))).filter((d) => d.severity === 1)).toEqual([]));
  it("check() errors land on the thing they name", async () => {
    const bad = JSON.stringify({ ...JSON.parse(jobs), utopia: { ...JSON.parse(jobs).utopia, actions: { ...JSON.parse(jobs).utopia.actions, broken: [{ op: "add", path: "/nowhere", value: 1 }] } } }, null, 1);
    const d = (await diagnostics(open(bad))).filter((x) => x.severity === 1 && /nowhere/.test(x.message as string));
    expect(d).toHaveLength(1);
    expect(d[0].range.start.line).toBe(bad.slice(0, bad.indexOf('"broken"')).split("\n").length - 1);
  });
  it("lint warnings and not-JSON are reported", async () => {
    const odd = JSON.parse(jobs); odd.utopia.permision = [];
    expect((await diagnostics(open(JSON.stringify(odd)))).some((d) => d.severity === 2 && /unknown key "permision"/.test(d.message as string))).toBe(true);
    expect((await diagnostics(open("{ nope")))[0].message).toMatch(/not JSON/);
  });
  it("completes keys and values from the schema, and explains them on hover", async () => {
    const text = '{"utopia": {"id": "x", "perm": 1}}', pos = at(text, '"perm', 5);
    const items = (await complete(open(text), pos))?.items.map((i) => i.label) ?? [];
    expect(items).toContain("permissions");
    const deep = '{"utopia": {"id": "x", "permissions": {"gr": 1}}}'; // a key of a part the app schema reaches by a relative $ref
    expect((await complete(open(deep), at(deep, '"gr', 3)))?.items.map((i) => i.label)).toContain("grants");
    expect(await hover(open(jobs), at(jobs, '"utopia": {', 4))).toBeTruthy();
  });
  it("goes from an event name to its action and from a child id to the component", () => {
    const doc = open(jobs), ev = at(jobs, '"name":"newClient"', 12) , go = definition(doc, ev.line === 0 && ev.character === 0 ? { line: 0, character: 0 } : ev);
    expect(go && doc.getText(go.range)).toBeTruthy();
    expect(doc.getText(go!.range)).toMatch(/^"newClient"/);
    const child = definition(doc, at(jobs, '"child":"add_c_t"', 12));
    expect(doc.getText(child!.range)).toBe('"add_c_t"');
  });
  it("speaks LSP over stdio: initialize, open, diagnostics", async () => {
    const p = spawn("npx", ["tsx", "packages/spec/bin/utopia-lsp.mts", "--stdio"], { stdio: ["pipe", "pipe", "inherit"] });
    const send = (m: object) => { const s = JSON.stringify(m); p.stdin.write(`Content-Length: ${Buffer.byteLength(s)}\r\n\r\n${s}`); };
    let buf = "";
    const got = new Promise<any[]>((res) => { const seen: any[] = []; p.stdout.on("data", (c) => { buf += c; for (;;) { const h = /Content-Length: (\d+)\r\n\r\n/.exec(buf); if (!h || buf.length < h.index + h[0].length + +h[1]) break; const body = buf.slice(h.index + h[0].length, h.index + h[0].length + +h[1]); buf = buf.slice(h.index + h[0].length + +h[1]); seen.push(JSON.parse(body)); if (seen.some((m) => m.method === "textDocument/publishDiagnostics")) res(seen); } }); });
    send({ jsonrpc: "2.0", id: 1, method: "initialize", params: { processId: null, rootUri: null, capabilities: {} } });
    send({ jsonrpc: "2.0", method: "initialized", params: {} });
    send({ jsonrpc: "2.0", method: "textDocument/didOpen", params: { textDocument: { uri: "file:///a.utopia.json", languageId: "json", version: 1, text: "{ nope" } } });
    const msgs = await got;
    p.kill();
    expect(msgs.find((m) => m.id === 1).result.capabilities.definitionProvider).toBe(true);
    expect(msgs.find((m) => m.method === "textDocument/publishDiagnostics").params.diagnostics[0].message).toMatch(/not JSON/);
  }, 60000);
});
