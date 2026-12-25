// @no-shell
// A shared app: what one person keeps as a file (photo, recording, attachment) reaches nobody else, only its name does. Whoever else opens and saves the entry must leave that name as it is.
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const disk = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, v: string) => void disk.set(k, String(v)), removeItem: (k: string) => void disk.delete(k), clear: () => disk.clear(), key: (i: number) => [...disk.keys()][i] ?? null, get length() { return disk.size; } } });
const { AppRuntime } = await import("@utopia/runtime/runtime");
const { initialData, parsePackage } = await import("@utopia/runtime/package");
type Any = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const PHONE = "file:///var/mobile/Containers/Data/Application/A1/Documents/";
/** The fields an app fills with a file, by the ops that make one, in a form it edits an entry in. */
const fieldsOf = (actions: Any) => {
  const into = new Set<string>();
  const each = (v: any): void => { // eslint-disable-line @typescript-eslint/no-explicit-any
    if (Array.isArray(v)) return v.forEach(each);
    if (!v || typeof v !== "object") return;
    if (v.op === "native" && ["pickImage", "record", "pickFile", "sketch", "picture"].includes(v.name) && !v.args?.text && /^\/draft\/\w+$/.test(v.into ?? "")) into.add(v.into.slice(7));
    if (v.op === "add" && /^\/draft\/\w+$/.test(v.path ?? "") && /\/ui\/(picked|pf|shot|file)\/uri/.test(JSON.stringify(v.value ?? null))) into.add(v.path.slice(7));
    Object.values(v).forEach(each);
  };
  each(actions);
  return [...into];
};
const run = async (rt: InstanceType<typeof AppRuntime>, name: string, context: Any = {}) => (await rt.onAction({ action: { name, context } } as never)).status;
const cases = readdirSync("apps").filter((f) => f.endsWith(".utopia.json")).flatMap((f) => {
  const raw = JSON.parse(readFileSync(`apps/${f}`, "utf8")) as Any, a = raw.utopia.actions ?? {}, fields = fieldsOf(a);
  const list = /"list": ?\{"@path": ?"\/(\w+)"\}/.exec(JSON.stringify(a.edit ?? null))?.[1];
  return fields.length && a.save && list ? [{ app: f.slice(0, -12), raw, fields, list }] : [];
});

describe("an entry with somebody else's files", () => {
  it("every app: opened, changed and saved, or opened and cancelled, it keeps their names", async () => {
    const lost: string[] = [], saved: string[] = [];
    for (const { app, raw, fields, list } of cases) {
      const pkg = parsePackage(raw), start = structuredClone(initialData(pkg)) as Any, first = (start[list] as Any[] | undefined)?.[0];
      const files = Object.fromEntries(fields.map((k, i) => [k, `${i % 2 ? "media:" : PHONE}f-${app}-${"0123456789abcdef".slice(i)}${"0123456789abcdef".slice(0, i)}.${k === "audio" ? "m4a" : "jpg"}`]));
      const texts = Object.fromEntries(Object.entries((start.draft ?? {}) as Any).map(([k, v]) => [k, v === "" ? (/date|day|due|when|until|expires/.test(k) ? "2026-12-23" : "1") : v]));
      const row: Any = { ...texts, ...first, id: "hers", ...files }, data = { ...start, [list]: [row] };
      const open = async () => { let now: Any = data; const rt = new AppRuntime(pkg, structuredClone(data) as never, { save: ((_: string, d: Any) => void (now = d)) as never, toast: () => undefined, native: async () => undefined }); await run(rt, "edit", row); return { rt, now: () => (rt as unknown as { data: Any }).data ?? now }; };
      const keeps = (d: Any, how: string) => { const r = (d[list] as Any[]).find((x) => x.id === "hers"); for (const k of fields) if (r?.[k] !== row[k]) lost.push(`${app} ${how}: ${k} is ${JSON.stringify(r?.[k])}`); return r; };
      const word = Object.entries(row).find(([k, v]) => typeof v === "string" && k in (start.draft ?? {}) && !fields.includes(k) && !/date|day|due|when|until|expires|id$/.test(k))?.[0];
      const s = await open();
      if (word) s.rt.write(`/draft/${word}`, "7");
      await run(s.rt, "save");
      const r = keeps(s.now(), "saved");
      if (word && (r as Any | undefined)?.[word] === "7") saved.push(app);
      if (raw.utopia.actions.cancel) { const c = await open(); await run(c.rt, "cancel"); keeps(c.now(), "cancelled"); }
    }
    expect(lost).toEqual([]);
    expect(saved.length).toBeGreaterThan(50);
  }, 170_000);
});
