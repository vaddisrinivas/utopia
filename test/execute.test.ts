// @no-shell
// ADR 0065: execute() = validate -> route -> run; data.* / file.read through a storage adapter; old ops unchanged.
import { beforeEach, describe, expect, it } from "vitest";
import { execute, useStorage, offer, clear } from "@utopia/runtime/capabilities";
import { z } from "zod";
import type { Adapter, Doc } from "../spec/v3/storage";

const mem = (): Adapter => {
  const t = new Map<string, Doc>();
  return {
    backend: "tinybase", setSchema: async () => {}, join: async () => ({ rows: [] }), subscribe: () => () => {}, close: async () => {}, tx: async (f) => f(mem()),
    get: async (c, id) => t.get(`${c}/${id}`), put: async (c, d) => void t.set(`${c}/${d.id}`, d), del: async (c, id) => void t.delete(`${c}/${id}`),
    query: async (c, q) => ({ rows: [...t].filter(([k]) => k.startsWith(`${c}/`)).map(([, d]) => d).filter((d) => Object.entries(q?.where ?? {}).every(([k, v]) => d[k] === v)) }),
    aggregate: async (c, w, g) => { const r = [...t].filter(([k]) => k.startsWith(`${c}/`)).map(([, d]) => d).filter((d) => Object.entries(w ?? {}).every(([k, v]) => d[k] === v)); return g.op === "count" ? r.length : r.reduce((s, d) => s + Number(d[g.field!]), 0); },
    readFile: async () => new Uint8Array([1, 2, 3]),
  };
};
const me = { kind: "app", id: "notes" } as const;
beforeEach(() => { clear(); const a = mem(); useStorage(() => a); });

describe("execute", () => {
  it("writes, reads, queries, aggregates", async () => {
    const w = await execute<{ id: string }>("data.write", { app: "notes", collection: "n", value: { t: "a", n: 2 } }, me);
    expect(w.ok).toBe(true);
    const id = (w as { value: { id: string } }).value.id;
    await execute("data.write", { app: "notes", collection: "n", value: { t: "b", n: 5 } }, me);
    expect(await execute("data.read", { app: "notes", collection: "n", id }, me)).toMatchObject({ ok: true, value: { id, t: "a" } });
    expect(await execute("data.query", { app: "notes", collection: "n", where: { t: "b" } }, me)).toMatchObject({ ok: true, value: { rows: [{ t: "b" }] } });
    expect(await execute("data.aggregate", { app: "notes", collection: "n", op: "sum", field: "n" }, me)).toMatchObject({ ok: true, value: 7 });
    expect(await execute("file.read", { app: "notes", ref: "x" }, me)).toMatchObject({ ok: true });
  });
  it("refuses bad args, other apps' data, and a guest write", async () => {
    expect(await execute("data.read", { app: "notes" }, me)).toMatchObject({ ok: false, code: "invalid" });
    expect(await execute("data.read", { app: "mail", collection: "n", id: "1" }, me)).toMatchObject({ ok: false, code: "denied" });
    useStorage(() => mem(), (c, app) => c.id === "notes" && app === "mail");
    expect(await execute("data.read", { app: "mail", collection: "n", id: "1" }, me)).toMatchObject({ ok: true });
    expect(await execute("data.write", { app: "notes", collection: "n", value: {} }, { kind: "guest", id: "g" })).toMatchObject({ ok: false });
  });
  it("routes existing plugin ops unchanged", async () => {
    offer({ id: "t.echo", perm: null, args: z.object({ x: z.string() }), run: (a) => a.x });
    expect(await execute("t.echo", { x: "hi" }, me)).toMatchObject({ ok: true, value: "hi" });
    expect(await execute("t.echo", {}, me)).toMatchObject({ ok: false });
  });
});
