import type { JsonObject } from "../a2ui";
import { library, native } from "./device";
import { initialData } from "./package";

/**
 * Workflows are plain data in the Workflows app: {"flows": [{id, name, on: "app/list", then: "app/list" | "notify" | "speak", item: {field: "… {field} …"}, text, enabled}]}.
 * When an item lands in `on`, the shell adds an item to `then` (or notifies / speaks), filling {field} from the new item.
 * Both apps must be opted in (Settings → Your data), so nothing moves between apps unless you said so.
 */
type Flow = { id: string; name?: string; on?: string; then?: string; item?: Record<string, string>; text?: string; enabled?: boolean };
type Row = JsonObject & { id?: string };
const fill = (t: unknown, item: Row) => String(t ?? "").replace(/\{(\w+)\}/g, (_, k) => String(item[k] ?? ""));
const SKIP = ["view", "ui", "draft", "stats"];
let depth = 0; // a flow that feeds another flow is fine; a loop stops after a few hops

export function runFlows(id: string, before: JsonObject | undefined, after: JsonObject) {
  if (depth > 3 || !library.flows(id)) return;
  const pkg = library.get(id), was0 = before ?? (pkg ? initialData(pkg) : {}); // never saved yet: its sample items aren't "new"
  const flows = ((library.data("workflows")?.flows ?? []) as Flow[]).filter((f) => f?.enabled !== false && f.on?.startsWith(`${id}/`));
  for (const f of flows) {
    const key = f.on!.slice(id.length + 1), was = new Set(((was0[key] ?? []) as Row[]).map((i) => i?.id));
    for (const item of ((after[key] ?? []) as Row[]).filter((i) => i && typeof i === "object" && !was.has(i.id))) {
      depth++;
      try {
        act(f, item);
      } finally {
        depth--;
      }
    }
  }
}

function act(f: Flow, item: Row) {
  const title = f.name || "Workflow", text = fill(f.text || "{text}{name}{title}", item);
  if (f.then === "notify" || f.then === "speak") {
    library.note({ app: "workflows", title, body: text });
    void native(f.then, f.then === "notify" ? { title, body: text, inSeconds: 1 } : text).catch(() => undefined);
    return;
  }
  const [app, list] = (f.then ?? "").split("/"), pkg = library.get(app);
  if (!pkg || !list || !library.flows(app)) return;
  const d = library.data(app) ?? initialData(pkg), row = Object.fromEntries(Object.entries(f.item ?? { text: "{text}{name}{title}" }).map(([k, v]) => [k, fill(v, item)]));
  library.save(app, { ...d, [list]: [...((d[list] ?? []) as Row[]), { id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, ...row }] });
  library.note({ app, title, body: `Added to ${pkg.name}: ${Object.values(row).filter(Boolean).join(" · ")}` });
}

/** What the Workflows app sees to build rules: the lists of opted-in apps, by name only — never their data. */
export const targets = () =>
  library.all().filter((p) => library.flows(p.utopia.id) && p.utopia.id !== "workflows").flatMap((p) =>
    Object.entries(library.data(p.utopia.id) ?? initialData(p)).filter(([k, v]) => Array.isArray(v) && !SKIP.includes(k) && !k.startsWith("$"))
      .map(([k]) => ({ label: `${p.utopia.icon ?? ""} ${p.name} › ${k}`, value: `${p.utopia.id}/${k}` })));

export const startFlows = () => library.onSave(runFlows);
