// @no-shell
// A person taps "attach", "photo", "from contacts", "scan" or "record" in an entry that already has one, and backs out, or the phone says no: the entry keeps what it had.
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { initialData, parsePackage } from "@utopia/runtime/package";
import { AppRuntime } from "@utopia/runtime/runtime";

type Any = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const PICKS = new Set(["pickFile", "pickImage", "pickVideo", "pickContact", "record", "scan", "location", "nfc", "sketch", "picture", "dictate"]);
const kinds = (v: unknown, out = new Set<string>()): Set<string> => {
  if (Array.isArray(v)) v.forEach((x) => kinds(x, out));
  else if (v && typeof v === "object") { const o = v as Any; const n = o.op === "native" ? o.name : o.native; if (typeof n === "string" && o.into && PICKS.has(n)) out.add(n); Object.values(o).forEach((x) => kinds(x, out)); }
  return out;
};
/** No loss: a line that says no photo was chosen; then a recorder that gave nothing back, which adds an entry and changes none. */
const MEANT = new Set(["spot-saver.photo draft/photoStatus", "audio-loop.rec sounds has 1 more"]);
const FILE = "media:f-a-0123456789abcdef.pdf";
type Loss = { app: string; action: string; kind: string; field: string; was: unknown; now: unknown };
/** Every action of every app that picks something, run over a filled-in form and row with a device that answers `native`: what the form or the rows no longer hold. */
async function losses(native: (kind?: string) => Promise<unknown>) {
  const out: Loss[] = []; let ran = 0;
  for (const f of readdirSync("apps").filter((x) => x.endsWith(".utopia.json"))) {
    const raw = JSON.parse(readFileSync(`apps/${f}`, "utf8")) as Any, actions = Object.entries((raw.utopia.actions ?? {}) as Any).filter(([, ops]) => kinds(ops).size);
    if (!actions.length) continue;
    const pkg = parsePackage(raw), start = structuredClone(initialData(pkg)) as Any;
    const full = (o: Any) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v === "" || v == null ? FILE : v]));
    const data: Any = Object.fromEntries(Object.entries(start).map(([k, v]) => [k, k === "ui" || k === "view" || k.startsWith("$") ? v : Array.isArray(v) ? v.map((r) => (r && typeof r === "object" && !Array.isArray(r) ? full(r) : r)) : v && typeof v === "object" ? full(v) : v]));
    for (const [action, ops] of actions) {
      const list = Object.values(data).find((v) => Array.isArray(v) && v[0]?.id) as Any[] | undefined;
      const rt = new AppRuntime(pkg, structuredClone(data) as never, { native: native as never, toast: () => undefined });
      const before = structuredClone(rt.data) as Any;
      await rt.onAction({ action: { name: action, context: { ...list?.[0] } } } as never); ran++;
      const after = rt.data as Any, kind = [...kinds(ops)].join("+");
      const cmp = (a: unknown, b: unknown, at: string): void => {
        if (Array.isArray(a) && Array.isArray(b) && b.length > a.length) out.push({ app: f.slice(0, -12), action, kind, field: `${at} has ${b.length - a.length} more`, was: a.length, now: b.length });
        if (a && typeof a === "object") { for (const k of Object.keys(a)) cmp((a as Any)[k], (b as Any | undefined)?.[k], `${at}/${k}`); return; }
        if (a !== undefined && a !== "" && !String(b ?? "").startsWith(String(a))) out.push({ app: f.slice(0, -12), action, kind, field: at, was: a, now: b });
      };
      for (const k of Object.keys(before)) if (!["ui", "view", "stats", "people"].includes(k) && !k.startsWith("$")) cmp(before[k], after[k], k);
    }
  }
  return { out, ran };
}
describe.each([
  ["called off", async (kind?: string) => { if (kind === "location" || kind === "fetch") throw new Error("offline"); return undefined; }], // where you are and a web page are never called off: they answer or fail
  ["refused or failed", async () => { throw new Error("Camera is turned off for Utopia"); }],
] as const)("a pick that is %s", (_, native) => {
  it("no app loses a field of the form or of a row", async () => {
    const { out, ran } = await losses(native);
    const own = out.filter((x) => !MEANT.has(`${x.app}.${x.action} ${x.field}`));
    expect(own.map((x) => `${x.app}.${x.action} (${x.kind}): ${x.field}`)).toEqual([]);
    expect(ran).toBeGreaterThan(500);
  }, 170_000);
});

describe("one entry with an attachment", () => {
  const A = "media:f-warranty-vault-0123456789abcdef.pdf", pick = { native: "pickFile", into: "/ui/picked" }, uri = { "@path": "/ui/picked/uri" };
  const open = (native: () => Promise<unknown>) => new AppRuntime(parsePackage(JSON.parse(readFileSync("apps/warranty-vault.utopia.json", "utf8"))), { warranties: [{ id: "w", product: "Kettle", file: A, files: [{ id: "f", uri: A }] }], draft: { product: "Kettle", file: A } } as never, { native: native as never, toast: () => undefined });
  const d = (rt: AppRuntime) => rt.data as Any;
  const off = async () => undefined, no = async () => { throw new Error("no"); }, yes = async () => ({ name: "b.pdf", uri: "media:new" });
  it.each([["called off", off], ["failed", no]])("%s: kept in the form, in a row and in a row's list of files", async (_, native) => {
    const rt = open(native);
    await rt.run([pick, { set: "/draft/file", to: uri }] as never, {});
    await rt.run([pick, { patch: "/warranties", id: "w", with: { file: uri, product: "Kettle 2" } }] as never, {});
    await rt.run([pick, { set: "/warranties/0/file", to: uri }] as never, {});
    expect([d(rt).draft.file, d(rt).warranties[0].file, d(rt).warranties[0].files]).toEqual([A, A, [{ id: "f", uri: A }]]);
    expect(d(rt).warranties[0].product).toBe(native === off ? "Kettle 2" : "Kettle");
  });
  it("a new choice replaces it, everywhere", async () => {
    const rt = open(yes);
    await rt.run([pick, { set: "/draft/file", to: uri }, { patch: "/warranties", id: "w", with: { file: uri } }] as never, {});
    expect([d(rt).draft.file, d(rt).warranties[0].file]).toEqual(["media:new", "media:new"]);
  });
  it("taken off on purpose it stays off, also when a pick is called off afterwards", async () => {
    const rt = open(off);
    await rt.onAction({ action: { name: "edit", context: { id: "w" } } } as never);
    rt.write("/draft/file", "");
    await rt.onAction({ action: { name: "pick_attach", context: {} } } as never);
    await rt.onAction({ action: { name: "save", context: {} } } as never);
    expect(d(rt).warranties[0].file || "").toBe("");
    const two = open(off);
    await two.run([pick, { set: "/draft/file", to: "" }, { patch: "/warranties", id: "w", with: { file: "" } }] as never, {});
    expect([d(two).draft.file, d(two).warranties[0].file]).toEqual(["", ""]);
  });
});
