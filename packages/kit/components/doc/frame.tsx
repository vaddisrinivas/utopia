// Frame (ADR 0079): a block of JSON components run over a small model of the host's data. `bind` says which host paths the model holds (read in, written back when the block changes them);
// `computed` paths of the model are worked out again after every change (what the block shows that follows from its data). The page lives in the block, not here.
import { useEffect, useLayoutEffect, useMemo, useRef, type ComponentProps } from "react";
import { useWindowDimensions, View } from "react-native";
import { MessageProcessor, ROOT_SCOPE, evaluate } from "@utopia/a2ui";
import { dbComponents } from "@utopia/blocks/dbPage";
import { NOTION_CATALOG_ID } from "@utopia/blocks/notionCatalog";
import { notionCatalogSpec } from "@utopia/runtime/package";
import { A2uiSurface, type ComponentRenderer, type RendererCatalog } from "@utopia/core/Surface";

type Block = { components: unknown[]; bind(def: Record<string, unknown>): Record<string, unknown>; computed: Record<string, unknown>; height?: (window: number) => number };
/** The renderer catalog the block draws with (set by utopiaCatalog.tsx, which imports this file). */
export const frameCatalog: { current: RendererCatalog | null } = { current: null };
type Surface = ComponentProps<typeof A2uiSurface>["processor"];
const live = (v: unknown) => !!v && typeof v === "object" && "@path" in v; // a binding to the host; a literal only starts the block off
const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);

const framed = (block: () => Block): ComponentRenderer => ({ def, node }) => {
  const b = useMemo(block, []), binds = b.bind(def), keys = Object.keys(binds), seen = useMemo(() => new Map<string, unknown>(), []);
  const host = useRef({ binds, node }); useLayoutEffect(() => { host.current = { binds, node }; }); // where the data stands now: a line or a note that came in above moves its path
  const proc = useMemo(() => {
    const p: Surface = new MessageProcessor({ catalogs: [notionCatalogSpec], limits: { componentsPerSurface: 400 } });
    const data = Object.fromEntries(keys.map((k) => [k, node.resolve(binds[k])]));
    keys.forEach((k) => seen.set(k, data[k]));
    p.process([{ version: "1.0", createSurface: { surfaceId: "f", catalogId: NOTION_CATALOG_ID, components: b.components, dataModel: { ...data, ui: {} } } }] as never);
    return p;
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const derive = () => { // the computed paths follow the model; writing one that did not change would loop
    const d = proc.getSurface("f")!.data as Record<string, unknown>;
    for (const [path, expr] of Object.entries(b.computed)) { const v = evaluate(expr, { data: d, scope: ROOT_SCOPE, functions: notionCatalogSpec.functions }); if (!same(d[path.slice(1)], v)) proc.setData("f", path, v); }
  };
  useMemo(derive, [proc]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { for (const k of keys) { const outer = node.resolve(binds[k]); if (live(binds[k]) && outer !== seen.get(k)) { seen.set(k, outer); proc.setData("f", `/${k}`, outer); } } }); // the host changed it
  useEffect(() => proc.subscribe(() => {
    const d = proc.getSurface("f")!.data as Record<string, unknown>, { binds, node } = host.current;
    for (const k of keys) if (live(binds[k]) && d[k] !== seen.get(k)) { seen.set(k, d[k]); node.write(binds[k], d[k]); } // the block changed it
    derive();
  }), [proc]); // eslint-disable-line react-hooks/exhaustive-deps
  const cat = frameCatalog.current, win = useWindowDimensions().height;
  return <View style={[{ flex: 1 }, b.height ? { height: b.height(win) } : null, node.style]} {...node.a11y}>{cat ? <A2uiSurface processor={proc} surfaceId="f" catalogs={[{ ...cat, id: NOTION_CATALOG_ID }]} /> : null}</View>;
};

const bound = (v: unknown) => (v && typeof v === "object" ? v : []);
/** `DatabasePage` (ADR 0073 §7): `database` {path}, `views` (a binding written back, or a list to start from), `pages` (for mentions in a row's page), `title`, `inline`. */
export const DatabasePage: ComponentRenderer = framed(() => ({
  components: dbComponents(),
  bind: (def) => { // in a note, the block's buttons, automations, reminders and totals name properties too: a rename reaches them
    const path = String((def.database as { path?: string } | undefined)?.path ?? ""), beside = path.endsWith("/child_database/database") ? Object.fromEntries(["buttons", "automations", "reminders", "stats"].map((k) => [k, { "@path": path.replace(/database$/, k) }])) : {};
    return { database: { "@path": path }, views: bound(def.views), pages: bound(def.pages), ...beside };
  },
  height: (win) => Math.max(360, win - 120), // rows are virtual: the page needs a height to fill
  computed: { "/d": { "@call": "dbDerive", args: { db: { "@path": "/database" }, views: { "@path": "/views" }, ui: { "@path": "/ui" } } } },
}));
