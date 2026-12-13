// The one collection pattern (ADR 0040), as a pure transform: a List whose template is one item of texts, an icon and event buttons becomes
// `List` with `item`, `primary` and `actions`. Used by scripts/collection-migrate.mts (the catalog's files) and packages/forge/play.ts (generated apps).
export type C = Record<string, unknown> & { id: string; component: string };

export const rel = (v: unknown) => { const p = (v as { "@path"?: unknown } | null)?.["@path"]; return typeof p === "string" && !p.startsWith("/") ? p : null; };

/** Every components array in an app file (each screen's), found by shape. */
export function arrays(o: unknown, out: C[][] = []): C[][] {
  if (Array.isArray(o)) { if (o.length && o.every((x) => x && typeof x === "object" && typeof (x as C).id === "string" && typeof (x as C).component === "string")) out.push(o as C[]); else o.forEach((x) => arrays(x, out)); }
  else if (o && typeof o === "object") Object.values(o).forEach((x) => arrays(x, out));
  return out;
}

/** System screens write their lists as a Column of cards, which looks like a banner to a script: these are the lists, by file and id. */
const SYSTEM_LISTS: Record<string, string[]> = { games: ["list"], removed: ["items"], history: ["kept"], conflicts: ["open", "done"], inbox: ["conflicts", "notes"] };
const CONTROLS = new Set(["Button", "TextField", "CheckBox", "ChoicePicker", "Slider", "DateTimeInput"]);
export function convert(comps: C[], report: string[], name: string): number {
  const named = SYSTEM_LISTS[/apps\/system\/([^/.]+)\.utopia\.json$/.exec(name)?.[1] ?? ""] ?? [];
  const byId = new Map(comps.map((c) => [c.id, c])), used = new Map<string, number>();
  const refs = (c: C): string[] => ["child", "children"].flatMap((k) => { const v = c[k]; return Array.isArray(v) ? v : typeof v === "string" ? [v] : [(v as { componentId?: string } | undefined)?.componentId]; }).filter((x): x is string => typeof x === "string");
  for (const c of comps) for (const id of refs(c)) used.set(id, (used.get(id) ?? 0) + 1);
  let n = 0;
  const done = new Map<string, Record<string, unknown>>(); // a row template shared by several lists: converted once, and each list gets the same item and actions
  for (const host of [...comps]) {
    if ((host.component !== "List" && !named.includes(host.id)) || host.direction === "horizontal" || host.item) continue; // a List is a list; a Column over a path is often a 0-or-1 block (a banner, a prompt)
    const tpl = host.children as { componentId?: string; path?: string } | undefined;
    if (!tpl || Array.isArray(tpl) || typeof tpl !== "object" || !tpl.componentId || typeof tpl.path !== "string") continue;
    const again = done.get(tpl.componentId);
    if (again) { Object.assign(host, { component: "List", children: { path: tpl.path }, ...structuredClone(again) }); report.push(`move ${name} ${host.id}: shares ${tpl.componentId}`); n++; continue; }
    const root = byId.get(tpl.componentId);
    if (!root || !["Card", "Row", "Column"].includes(root.component)) { report.push(`skip ${name} ${host.id}: its item is a ${root?.component ?? "missing component"}`); continue; }
    const tree: string[] = [], texts: C[] = [], buttons: C[] = [], others: C[] = [], parent = new Map<string, C>();
    let why = "";
    const visit = (id: string, up?: C) => {
      const c = byId.get(id); if (!c) return void (why ||= `missing ${id}`);
      if (tree.includes(id)) return;
      tree.push(id); if (up) parent.set(id, up);
      if (id !== root.id && (used.get(id) ?? 0) > 1) why ||= `${id} is used elsewhere`;
      if (c.component === "Text") return void texts.push(c);
      if (c.component === "Button") { buttons.push(c); return refs(c).forEach((k) => visit(k, c)); }
      if (!["Card", "Row", "Column"].includes(c.component)) others.push(c);
      refs(c).forEach((k) => visit(k, c));
    };
    visit(root.id);
    if (why) { report.push(`skip ${name} ${host.id}: ${why}`); continue; }
    // buttons with a fixed label and an event, not inside a conditional part, become the row's actions
    const fixed = (b: C) => { const t = byId.get(String(b.child)); return t?.component === "Text" && (typeof t.text === "string" || rel(t.text)) ? (t.text as string | { "@path": string }) : undefined; }; // a fixed label, or one read from the item
    const cond = (b: C) => { const p = parent.get(b.id); return !!p && !Array.isArray(p.children) && typeof p.children === "object"; };
    const out = buttons.filter((b) => fixed(b) !== undefined && (b.action as { event?: unknown } | undefined)?.event && !cond(b));
    // `visible` (who may see the button) and the button's accessibility label travel with it: an action is never shown to someone its button wasn't
    const shown = (b: C) => { const v: unknown[] = []; for (let c: C | undefined = b; c; c = parent.get(c.id)) if (c.visible !== undefined) v.push(c.visible); return v.length > 1 ? { "@call": "and", args: { values: v } } : v[0]; }; // the button's own condition and every container's above it
    const acts = out.map((b) => ({ label: fixed(b)!, action: b.action, danger: b.variant === "danger" || undefined, quiet: b.variant === "borderless", visible: shown(b), a11y: (b["@accessibility"] as { label?: unknown } | undefined)?.label }));
    const primary = acts.find((a) => !a.quiet && !a.danger), rest = acts.filter((a) => a !== primary); // a destructive button is never the row's tap: it waits in the menu, which asks first
    const clean = (a: (typeof acts)[number]) => ({ label: a.label, action: a.action, ...(a.danger && { danger: true }), ...(a.visible !== undefined && { visible: a.visible }), ...(a.a11y !== undefined && { a11y: a.a11y }) });
    const gone = new Set(out.flatMap((b) => [b.id, String(b.child)]));
    // a conditional lone button running the same event as an action is a duplicate (Continue beside Play): it goes too
    for (const b of buttons) if (cond(b) && acts.some((a) => JSON.stringify((a.action as { event: { name: unknown } }).event.name) === JSON.stringify((b.action as { event?: { name?: unknown } } | undefined)?.event?.name))) { const p = parent.get(b.id)!; gone.add(b.id); gone.add(String(b.child)); gone.add(p.id); }
    const plainText = texts.filter((t) => !gone.has(t.id)).every((t) => rel(t.text)), keptButtons = buttons.filter((b) => !gone.has(b.id));
    const plain = plainText && !keptButtons.length && others.every((o) => ["Avatar", "Icon", "Glyph", "Divider"].includes(o.component));
    let item: Record<string, unknown>, drop: Set<string>, tap = true;
    if (plain) {
      const tx = texts.filter((t) => !gone.has(t.id)).map((t) => ({ path: rel(t.text)!, caption: t.variant === "caption" }));
      if (!tx.length) { report.push(`skip ${name} ${host.id}: no text read from the item`); continue; }
      const av = others.find((o) => o.component === "Avatar" || o.component === "Icon"), [title, ...more] = tx, sub = more.find((x) => x.caption), meta = more.filter((x) => x !== sub).map((x) => x.path);
      item = { title: title.path, ...(sub && { sub: sub.path }), ...(av && rel(av.icon) && { icon: rel(av.icon) }), ...(av && rel(av.color) && { color: rel(av.color) }), ...(meta.length && { meta }) };
      drop = new Set(tree);
    } else {
      // the item's own content stays as the view; the extracted buttons (and rows they leave empty) go; a Card's frame is the row's now
      for (const c of comps) if (tree.includes(c.id) && Array.isArray(c.children)) c.children = (c.children as string[]).filter((k) => !gone.has(k));
      for (const c of [...comps].reverse()) if (tree.includes(c.id) && ["Row", "Column"].includes(c.component) && Array.isArray(c.children) && !c.children.length && c.id !== root.id) { gone.add(c.id); const p = parent.get(c.id); if (p && Array.isArray(p.children)) p.children = (p.children as string[]).filter((k) => k !== c.id); }
      const view = root.component === "Card" ? String(root.child) : root.id;
      item = { view };
      drop = new Set([...gone, ...(root.component === "Card" ? [root.id] : [])]);
      tap = !tree.some((id) => !drop.has(id) && CONTROLS.has(byId.get(id)?.component ?? ""));
    }
    const fields = { item, ...(primary && { primary: clean(primary) }), ...(rest.length && { actions: rest.map(clean) }), ...(!tap && { tap: false }) };
    done.set(tpl.componentId, structuredClone(fields));
    Object.assign(host, { component: "List", children: { path: tpl.path }, ...fields });
    for (let k = comps.length - 1; k >= 0; k--) if (drop.has(comps[k].id)) comps.splice(k, 1);
    report.push(`move ${name} ${host.id}: ${plain ? "fields" : `view ${String(item.view)}`}; ${acts.length} action(s)${tap ? "" : ", own controls"}`);
    n++;
  }
  return n;
}

/** Every list in an app moved to the collection pattern, in place. */
export const collections = <T>(app: T): T => (arrays(app).forEach((comps) => convert(comps, [], "")), app);
