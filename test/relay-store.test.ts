// @no-shell
// The relay's storage (scripts/relay.mts): a space that can't be read is a 500 and never an empty one, writes are atomic, and quotas answer 507.
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const renames = vi.hoisted(() => ({ to: [] as string[] }));
vi.mock("node:fs", async (orig) => {
  const fs = await orig<typeof import("node:fs")>();
  return { ...fs, renameSync: (a: string, b: string) => { renames.to.push(b); return fs.renameSync(a, b); } };
});
const dir = mkdtempSync(join(tmpdir(), "relay-store-"));
process.env.RELAY_DIR = dir;
process.env.RELAY_MAX_SPACES = "5";
process.env.RELAY_MAX_BYTES = "600";
// @ts-expect-error tsx-only script path
const { relay } = await import("../scripts/relay.mts");
let base = "";
beforeAll(async () => {
  await new Promise<void>((r) => relay.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(relay.address() as { port: number }).port}`;
});
afterAll(() => new Promise<void>((r) => relay.close(() => r())));

const id = (n: number) => String(n).repeat(32);
const put = (path: string, body: unknown) => fetch(base + path, { method: "PUT", body: JSON.stringify(body), headers: { "content-type": "application/json" } });
const sha = (k: string) => createHash("sha256").update(k).digest("hex");

describe("an unreadable space is never an empty one", () => {
  it("a corrupt file answers 500 on GET and PUT, stays as it was, and the log holds neither content nor the id (the relay's logging rule)", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    writeFileSync(join(dir, `${id(1)}.json`), '{"rev":4,"blob":"deadbeef" oops');
    const g = await fetch(`${base}/s/${id(1)}`);
    expect(g.status).toBe(500);
    expect((await put(`/s/${id(1)}`, { rev: 0, blob: "ab" })).status).toBe(500);
    expect(readFileSync(join(dir, `${id(1)}.json`), "utf8")).toBe('{"rev":4,"blob":"deadbeef" oops');
    const logged = log.mock.calls.flat().join(" ");
    expect(logged).toContain("corrupt");
    expect(logged).not.toContain(id(1));
    expect(logged).not.toContain("deadbeef");
    log.mockRestore();
  });
  it("a file that can't be read at all (not ENOENT) is a 500 too", async () => {
    mkdirSync(join(dir, `${id(2)}.json`)); // reading a directory fails with EISDIR
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    expect((await fetch(`${base}/s/${id(2)}`)).status).toBe(500);
    vi.restoreAllMocks();
  });
  it("only a missing file is rev 0", async () => {
    expect(await (await fetch(`${base}/s/${id(3)}`)).json()).toEqual({ rev: 0 });
  });
});

describe("atomic writes", () => {
  it("space, hook and page files are written to a temp file and renamed, leaving no temp file", async () => {
    renames.to = [];
    expect((await put(`/s/${id(4)}`, { rev: 0, blob: "ab" })).status).toBe(200);
    const hook = "d".repeat(64), page = "e".repeat(32);
    expect((await fetch(`${base}/hook/${hook}`, { method: "PUT", body: JSON.stringify({ lock: sha("k") }) })).status).toBe(200);
    expect((await put(`/p/${page}`, { lock: sha("k"), pub: { title: "t", items: [], formats: {}, updated: 1 } })).status).toBe(200);
    expect(renames.to.map((p) => p.replace(dir, ""))).toEqual([`/${id(4)}.json`, `/hooks/${hook}.json`, `/pub/${page}.json`]);
    for (const d of [dir, join(dir, "hooks"), join(dir, "pub")]) expect(readdirSync(d).filter((f) => f.endsWith(".tmp"))).toEqual([]);
    expect(JSON.parse(readFileSync(join(dir, "hooks", `${hook}.json`), "utf8")).lock).toBe(sha("k"));
  });
});

describe("quotas", () => {
  it("a space past RELAY_MAX_SPACES is 507; existing spaces still read and write", async () => {
    // id(1), id(2) (corrupt / directory), id(4), the hook and the page: five stored files, hooks and pages count too
    const r = await put(`/s/${id(5)}`, { rev: 0, blob: "ab" });
    expect([r.status, r.headers.get("x-relay-error")]).toEqual([507, "this relay has reached its limit of stored spaces, hooks and pages"]);
    expect((await fetch(`${base}/s/${id(4)}`)).status).toBe(200);
    expect((await put(`/s/${id(4)}`, { rev: 1, blob: "abcd" })).status).toBe(200);
  });
  it("a new hook or page past the limit is 507 too", async () => {
    expect((await fetch(`${base}/hook/${"c".repeat(64)}`, { method: "PUT", body: JSON.stringify({ lock: sha("k") }) })).status).toBe(507);
    expect((await put(`/p/${"f".repeat(32)}`, { lock: sha("k"), pub: { title: "t", items: [], formats: {}, updated: 1 } })).status).toBe(507);
  });
  it("growing past RELAY_MAX_BYTES is 507, and a smaller write is still accepted", async () => {
    const big = "ab".repeat(400);
    const r = await put(`/s/${id(4)}`, { rev: 2, blob: big });
    expect([r.status, r.headers.get("x-relay-error")]).toEqual([507, "this relay's storage is full"]);
    expect((await fetch(`${base}/s/${id(4)}`)).status).toBe(200); // reads are never refused
    expect((await put(`/s/${id(4)}`, { rev: 2, blob: "ab" })).status).toBe(200);
  });
});
