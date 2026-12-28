// `DocPage` (ADR 0079; docs/maintainer/notes-editor.md): one document of a list as a page: a big editable title, an optional icon and cover, property rows under it (they show only once they hold something; "Add a property" lists
// the rest), then the RichEditor on the row's blocks. The document is one row of a list in the data (`list`, the row whose `id` is `id`): its blocks are the row's `children`, its other fields
// (`fields`: tags, folder, colour, favourite…) are its properties. A row saved before it had blocks (only `body` Markdown, a `photo`, rows in `checks`) turns into blocks the first time it opens
// (packages/blocks/noteMd.ts); `body` keeps mirroring the blocks as Markdown for search, widgets and links.
import { createElement, useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, Text, TextInput, View, useWindowDimensions } from "react-native";
import type { Block } from "@utopia/blocks/notion";
import { newId } from "@utopia/util/id";
import { fromSlash, make, textOf } from "@utopia/blocks/editor";
import { blocksToMd, noteBlocks } from "@utopia/blocks/noteMd";
import { dbPath, isDb, mended } from "@utopia/blocks/notionTree";
import { PROP_TYPES, addProp, removeProp, setProp, type Prop, type PropType } from "@utopia/blocks/noteProps";
import { theme } from "@utopia/theme/theme";
import { DatabasePage } from "./frame";
import { BlockEditor } from "./lazyEditor";
import type { ComponentRenderer, NodeApi } from "@utopia/core/Surface";
import covers from "@utopia/blocks/covers.json";
import { w as tw } from "@utopia/core/host";

const c = { ...theme.color, bg: "transparent" }, WEB = typeof document !== "undefined";
type Row = Record<string, unknown> & { id: string; title?: string; icon?: string; tags?: string[]; folder?: string; color?: string; pinned?: boolean; props?: Prop[]; children?: Block[]; body?: string; photo?: string; blocks?: string };
const PILL_H = 24, ROW_H = 28, PROP_H = 32, NAME_W = 120, OPTS_W = 160, LABEL_W = 90; // property-row sizes
const ICONS = ["📝", "💡", "📌", "✅", "📚", "🗓️", "🛒", "🍝", "✈️", "💼", "🏋️", "🎁"];
const COLORS = c.series.slice(0, 6); // cover colours come from the palette
const PROPS = [{ key: "tags", label: "Tags" }, { key: "folder", label: "Folder" }, { key: "pinned", label: "Favourite" }] as const;
type PropKey = (typeof PROPS)[number]["key"];
const filled = (r: Row, k: PropKey) => (k === "tags" ? (r.tags ?? []).length > 0 : k === "pinned" ? r.pinned === true : !!r[k]);

/** A cover is one CSS string in `color`: a plain colour, a gradient from covers.json, or `url(data:…)` from an uploaded file. */
const coverStyle = (v: string) => (/^(#|rgb|hsl)/i.test(v) ? { backgroundColor: v } : WEB ? { backgroundImage: v, backgroundSize: "cover", backgroundPosition: "center" } : { backgroundColor: v.match(/#[0-9a-f]{6}/i)?.[0] ?? c.raised }) as object; // error-ok: a colour-format detector, says nothing itself
/** An uploaded image, scaled to at most 1400px wide (JPEG) so the note stays small. */
const pickCover = (done: (css: string) => void) => {
  const inp = document.createElement("input"); inp.type = "file"; inp.accept = "image/*";
  inp.onchange = () => { const f = inp.files?.[0]; if (!f) return; const img = new Image(); img.onload = () => { const k = Math.min(1, 1400 / img.width), cv = document.createElement("canvas"); cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k); cv.getContext("2d")?.drawImage(img, 0, 0, cv.width, cv.height); done(`url(${cv.toDataURL("image/jpeg", 0.8)})`); URL.revokeObjectURL(img.src); }; img.src = URL.createObjectURL(f); };
  inp.click();
};

const Chip = ({ text, off }: { text: string; off?: () => void }) => (
  <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: theme.space(2), borderRadius: theme.round.sm, backgroundColor: c.raised, minHeight: PILL_H }}>
    <Text style={{ color: c.text, fontSize: theme.size.sm }}>{text}</Text>
    {off ? <Pressable role="button" aria-label={`${tw("Remove")} ${text}`} onPress={off} style={{ paddingLeft: theme.space(1) }}><Text style={{ color: c.muted }} aria-hidden>✕</Text></Pressable> : null}
  </View>
);
const Small = ({ label, on, children }: { label: string; on: () => void; children?: React.ReactNode }) => (
  <Pressable role="button" aria-label={label} onPress={on} style={{ minHeight: ROW_H, justifyContent: "center", paddingHorizontal: theme.space(2), borderRadius: theme.round.sm }}>
    {children ?? <Text style={{ color: c.muted, fontSize: theme.size.sm }}>{label}</Text>}
  </Pressable>
);

const rowsIn = (b: Block | undefined) => (isDb(b) ? b.child_database.database.rows.length : 0);
/** A page left with a database alone would lose its text fields: it keeps a line to write on. */
const writable = (all: Block[]) => (all.length === 1 && isDb(all[0]) ? [...all, make("paragraph")] : all);
/** The blocks with a new database at the end and a line under it (the empty last line, when there is one). */
const withDb = (kids: Block[]) => { const last = kids.at(-1), spare = last?.type === "paragraph" && !textOf(last) && !last.children?.length; return [...(spare ? kids.slice(0, -1) : kids), fromSlash("database", tw), spare ? last : make("paragraph")]; };
/** The note with its blocks in order (notionTree `mended`); one whose text was not blocks yet gets it as blocks. The same row when all is well. */
function whole(row: Row): Row {
  const now = Array.isArray(row.children) ? mended(row.children, row.id, () => fromSlash("database", tw)) : row.children;
  if (!now || now === row.children) return row;
  return { ...row, children: now.some((b) => !isDb(b)) ? now : [...(row.body ? noteBlocks(row) : [make("paragraph")]), ...now] };
}
function RemoveDb({ rows, on }: { rows: number; on: () => void }) {
  const [sure, setSure] = useState(false);
  return <View style={{ alignItems: "flex-end" }}><Small label={sure ? tw("Remove it with its rows?") : tw("Remove database")} on={() => (rows && !sure ? setSure(true) : on())} /></View>;
}
/** A database that stands inside another block, over the note. */
const Over = ({ at, close, view }: { at: string | undefined; close: () => void; view: (at: string) => React.ReactNode }) => (at === undefined ? null : (
  <View role="dialog" aria-label={tw("Database")} style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, zIndex: 40, backgroundColor: theme.color.bg }}>
    <Small label={tw("Close")} on={close} />
    <View style={{ flex: 1 }}>{view(at)}</View>
  </View>));

/** The page as it is drawn: runs of text (each its own editor, named after the database above it) and the databases between them. */
function segsOf(kids: Block[]) {
  const segs: { n: number; from: number; to: number; db?: number; key?: string }[] = [];
  for (let i = 0, from = 0, n = 0; i <= kids.length; i++) if (i === kids.length || kids[i].type === "child_database") { segs.push({ n: n++, from, to: i, key: from ? kids[from - 1].id : "0" }); if (i < kids.length) segs.push({ n: -1, from: i, to: i + 1, db: i }); from = i + 1; }
  return segs;
}

function Page({ node, list, at, row: saved, def }: { node: NodeApi; list: string; at: number; row: Row; def: Record<string, unknown> }) {
  const row = whole(saved), broken = row !== saved;
  const path = (k: string) => ({ "@path": `${list}/${at}/${k}` }), put = (k: string, v: unknown) => node.write(path(k), v);
  const narrow = useWindowDimensions().width < 600, EDGE = narrow ? 16 : theme.space(3) + 40; // one left edge for icon, title, properties, body and the footer buttons (the editor has its own 40px padding, 16px on phones: page.css)
  const [hover, setHover] = useState(false), [pickCovers, setPickCovers] = useState(false), [showIcons, setShowIcons] = useState(false), [open, setOpen] = useState<PropKey | null>(null), [adding, setAdding] = useState(false), [tag, setTag] = useState(""), [np, setNp] = useState<{ name: string; type: PropType; opts: string }>({ name: "", type: "text", opts: "" });
  const checks = (node.resolve({ "@path": "/checks" }) as { id?: string; page?: string; text?: string; done?: boolean }[] | undefined) ?? [];
  useEffect(() => { if (!pickCovers || !WEB) return; (document.activeElement as HTMLElement | null)?.blur(); /* the editor iframe would keep the keys */ const k = (e: KeyboardEvent) => e.key === "Escape" && setPickCovers(false); document.addEventListener("keydown", k); return () => document.removeEventListener("keydown", k); }, [pickCovers]);
  const sheet = ( // a panel under "Edit cover" (full width on phones); outside click, Esc and Done close it
    <View role="dialog" aria-label={tw("Cover")} style={[{ zIndex: 31, backgroundColor: theme.color.bg, borderRadius: theme.round.md, padding: theme.space(3), gap: theme.space(2), borderWidth: 1, borderColor: theme.color.border }, { position: "absolute", top: "100%", marginTop: 4, ...(narrow ? { left: 0, right: 0 } : { right: theme.space(2), width: 360 }) }] as object}>
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: theme.space(2) }}>
                  {covers.covers.map((k) => <Pressable key={k.id} role="menuitem" aria-label={tw(k.label)} aria-checked={row.color === k.css} onPress={() => put("color", k.css)} style={[{ width: 76, height: 48, borderRadius: theme.round.sm, borderWidth: row.color === k.css ? 2 : 0, borderColor: c.text }, coverStyle(k.css)]} />)}
                </View>
                <View style={{ flexDirection: "row", gap: theme.space(2) }}>
                  {COLORS.map((k) => <Pressable key={k} role="menuitem" aria-label={k} onPress={() => put("color", k)} style={{ width: 28, height: 28, borderRadius: theme.round.lg, backgroundColor: k, borderWidth: row.color === k ? 2 : 0, borderColor: c.text }} />)}
                </View>
                <View style={{ flexDirection: "row", gap: theme.space(3) }}>
                  {WEB ? <Small label={tw("Upload")} on={() => pickCover((css) => put("color", css))} /> : null}
                  <Small label={tw("Remove cover")} on={() => { put("color", ""); setPickCovers(false); }} />
                  <View style={{ flex: 1 }} />
                  <Small label={tw("Done")} on={() => setPickCovers(false)} />
                </View>
              </View>
  );
  const migrated = Array.isArray(row.children);
  useEffect(() => { if (broken) put("children", row.children); }, [broken, row.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { // a note from before blocks: its text, photo and checklist become blocks, once
    if (migrated) return;
    const mine = checks.filter((x) => x.page === row.id), made = noteBlocks(row, mine, new Map((node.resolve({ "@path": list }) as Row[]).filter((r) => r.title).map((r) => [String(r.title).trim().toLowerCase(), r.id])));
    put("children", made);
    if (row.photo) put("photo", "");
    if (row.blocks) put("blocks", "");
    if (mine.length) node.write({ "@path": "/checks" }, checks.filter((x) => x.page !== row.id));
  }, [migrated, row.id]); // eslint-disable-line react-hooks/exhaustive-deps
  // the editor writes the block array; the note's `updated` and its Markdown mirror follow it
  const spy: NodeApi = { ...node, write: (b, v) => {
    node.write(b, v);
    if (Array.isArray(v) && (b as { "@path"?: string })?.["@path"] === `${list}/${at}/children`) { node.write(path("updated"), new Date().toISOString()); node.write(path("body"), v.length < 3000 ? blocksToMd(v as Block[]) : row.body ?? ""); }
  } };
  const pages = (node.resolve({ "@path": list }) as Row[] | undefined ?? []).map((r) => ({ id: r.id, title: r.title ?? "" }));
  const dbOnly = Array.isArray(row.children) && row.children.length === 1 && row.children[0].type === "child_database", wide = dbOnly ? undefined : 860, see = hover || adding || pickCovers || !WEB, Shell: React.ElementType = dbOnly ? View : ScrollView, shown = PROPS.filter((p) => filled(row, p.key) || open === p.key), hidden = PROPS.filter((p) => !shown.includes(p));
  const [inner, setInner] = useState(""), innerAt = inner ? dbPath(row.children ?? [], inner) : undefined; // a database inside another block, opened over the note
  const openNote = def.onOpenPage ? (id: string) => { const i = (node.resolve({ "@path": list }) as Row[]).findIndex((r) => r.id === id); if (i >= 0) node.dispatch(def.onOpenPage, { path: { "@path": list }, index: i }); } : undefined, openPage = (id: string) => (dbPath(row.children ?? [], id) ? setInner(id) : openNote?.(id));
  const title = useRef<React.ComponentRef<typeof TextInput>>(null), foci = useRef<(((at: "start" | "end") => void) | null)[]>([]), [tall, setTall] = useState<Record<string, number>>({}), added = useRef("");
  const kids = row.children ?? [], segs = segsOf(kids);
  const save = (all: Block[]) => { added.current = all.find((x) => isDb(x) && !kids.some((k) => k.id === x.id))?.id ?? added.current; spy.write(path("children"), writable(all)); };
  const drop = (id: string) => save(kids.filter((b) => b.id !== id));
  const undo = () => { const b = kids.find((x) => x.id === added.current); added.current = ""; if (b && !rowsIn(b)) drop(b.id); }; // one with rows is work: only Remove takes it
  const append = () => save(withDb(kids));
  const dbView = (i: number | string) => createElement(DatabasePage, { def: { id: `db-${i}`, component: "DatabasePage", database: { path: `${list}/${at}/children/${i}/child_database/database` }, views: { "@path": `${list}/${at}/children/${i}/child_database/views` }, inline: true } as never, node });
  return (
    <View style={{ flex: 1, backgroundColor: c.bg, overflow: "hidden" }} aria-label={tw("Page")} {...(WEB ? ({ onMouseEnter: () => setHover(true), onMouseLeave: () => setHover(false) } as object) : {})}>
      <Shell {...(dbOnly ? { style: { flex: 1 } } : { style: { flex: 1 }, contentContainerStyle: { flexGrow: 1 }, keyboardShouldPersistTaps: "handled" })}>
      {row.color ? (
        <View style={[{ height: narrow ? 120 : 200, width: "100%", justifyContent: "flex-end", alignItems: "flex-end", padding: theme.space(2), zIndex: 5 }, coverStyle(row.color)]} aria-label={tw("Cover")}>
          <Pressable role="button" aria-label={tw("Edit cover")} aria-expanded={pickCovers} onPress={() => setPickCovers(!pickCovers)} style={{ minHeight: ROW_H, paddingHorizontal: theme.space(2), justifyContent: "center", borderRadius: theme.round.sm, backgroundColor: theme.color.surface, opacity: see || narrow ? 1 : 0 }}><Text style={{ color: c.text, fontSize: theme.size.sm }}>{tw("Edit cover")}</Text></Pressable>
          {pickCovers ? <><Pressable aria-label={tw("Close")} onPress={() => setPickCovers(false)} style={{ position: "absolute", top: -3000, left: -3000, right: -3000, bottom: -3000, zIndex: 30 }} />{sheet}</> : null}
        </View>) : null}
      {row.icon ? <View pointerEvents="box-none" style={{ width: "100%", maxWidth: wide, alignSelf: "center", zIndex: pickCovers && narrow ? 0 : 6, marginTop: row.color ? -38 : theme.space(6) }}><Pressable role="button" aria-label={tw("Icon")} onPress={() => setShowIcons(!showIcons)} style={{ alignSelf: "flex-start", marginLeft: EDGE }}><Text style={{ fontSize: theme.space(16), lineHeight: theme.space(19), textAlign: "left" }}>{row.icon}</Text></Pressable></View> : null}
      <View style={{ width: "100%", maxWidth: wide, alignSelf: "center", flex: dbOnly ? 1 : undefined }}>
      <View style={{ paddingHorizontal: EDGE, paddingTop: row.icon ? 0 : theme.space(6), gap: theme.space(1) }}>
        <View style={{ flexDirection: "row", gap: theme.space(1), minHeight: ROW_H, opacity: see || !row.title ? 1 : 0 }}>
          {!row.icon ? <Small label={tw("Add icon")} on={() => setShowIcons(!showIcons)} /> : null}
          {!row.color ? <Small label={tw("Add cover")} on={() => { put("color", covers.covers[0].css); setPickCovers(true); }} /> : null}
        </View>
        <View style={{ flexDirection: "row", alignItems: "center", gap: theme.space(2) }}>
          <TextInput ref={title} aria-label={tw("Title")} value={row.title ?? ""} placeholder={tw("Untitled")} placeholderTextColor={c.muted} onChangeText={(t) => { put("title", t); put("updated", new Date().toISOString()); }}
            style={{ flex: 1, color: c.text, fontFamily: theme.paperFont, fontSize: theme.font.h1, fontWeight: "700", paddingVertical: theme.space(1), ...(WEB ? { outlineStyle: "none" } : {}) } as object} />
        </View>
        {showIcons ? (
          <View role="menu" aria-label={tw("Icon")} style={{ flexDirection: "row", flexWrap: "wrap", gap: 2 }}>
            {ICONS.map((i) => <Pressable key={i} role="menuitem" aria-label={i} onPress={() => { put("icon", i); setShowIcons(false); }} style={{ minWidth: 36, minHeight: 36, alignItems: "center", justifyContent: "center" }}><Text style={{ fontSize: theme.size.lg }}>{i}</Text></Pressable>)}
            {row.icon ? <Small label={tw("Remove")} on={() => { put("icon", ""); setShowIcons(false); }} /> : null}
          </View>) : null}
        {shown.map((p) => (
          <View key={p.key} style={{ flexDirection: "row", alignItems: "center", gap: theme.space(2), minHeight: PROP_H, flexWrap: "wrap" }}>
            <Text style={{ width: LABEL_W, color: c.muted, fontSize: theme.size.sm }}>{tw(p.label)}</Text>
            {p.key === "tags" ? <>
              {(row.tags ?? []).map((t) => <Chip key={t} text={t} off={() => put("tags", (row.tags ?? []).filter((x) => x !== t))} />)}
              <TextInput aria-label={tw("Add tag")} value={tag} onChangeText={setTag} placeholder={tw("Add tag")} placeholderTextColor={c.muted} onSubmitEditing={() => { const t = tag.trim(); if (t && !(row.tags ?? []).includes(t)) { put("tags", [...(row.tags ?? []), t]); const set = (node.resolve({ "@path": "/tagset" }) as { name?: string }[] | undefined) ?? []; if (!set.some((x) => x.name === t)) node.write({ "@path": "/tagset" }, [...set, { id: newId(), name: t, key: t }]); } setTag(""); }} style={{ color: c.text, minWidth: 80, ...(WEB ? { outlineStyle: "none" } : {}) } as object} />
            </> : null}
            {p.key === "folder" ? <TextInput aria-label={tw("Folder")} value={row.folder ?? ""} onChangeText={(t) => put("folder", t)} placeholder={tw("Folder")} placeholderTextColor={c.muted} style={{ flex: 1, color: c.text, ...(WEB ? { outlineStyle: "none" } : {}) } as object} /> : null}
            {p.key === "pinned" ? <Pressable role="checkbox" aria-checked={!!row.pinned} aria-label={tw("Favourite")} onPress={() => put("pinned", !row.pinned)} style={{ minHeight: ROW_H, justifyContent: "center" }}><Text style={{ color: c.text }}>{row.pinned ? "★" : "☆"}</Text></Pressable> : null}
          </View>))}
        {(row.props ?? []).map((p, i) => (
          <View key={p.name} style={{ flexDirection: "row", alignItems: "center", gap: theme.space(2), minHeight: PROP_H, flexWrap: "wrap" }}>
            <Text style={{ width: LABEL_W, color: c.muted, fontSize: theme.size.sm }} numberOfLines={1}>{p.name}</Text>
            {p.type === "checkbox" ? <Pressable role="checkbox" aria-checked={p.value === "true"} aria-label={p.name} onPress={() => put("props", setProp(row.props, i, p.value === "true" ? "" : "true"))} style={{ minHeight: ROW_H, justifyContent: "center" }}><Text style={{ color: c.text }}>{p.value === "true" ? "☑" : "☐"}</Text></Pressable> : null}
            {p.type === "select" ? (p.options ?? []).map((o) => <Pressable key={o} role="button" aria-label={`${p.name}: ${o}`} aria-pressed={p.value === o} onPress={() => put("props", setProp(row.props, i, p.value === o ? "" : o))} style={{ paddingHorizontal: theme.space(2), minHeight: PILL_H, justifyContent: "center", borderRadius: theme.round.sm, backgroundColor: p.value === o ? c.raised : "transparent", borderWidth: 1, borderColor: c.raised }}><Text style={{ color: c.text, fontSize: theme.size.sm }}>{o}</Text></Pressable>) : null}
            {p.type !== "checkbox" && p.type !== "select" ? <TextInput aria-label={p.name} value={p.value} keyboardType={p.type === "number" ? "numeric" : p.type === "url" ? "url" : "default"} onChangeText={(t) => put("props", setProp(row.props, i, t))} placeholder={p.type === "date" ? "YYYY-MM-DD" : p.name} placeholderTextColor={c.muted} style={{ flex: 1, color: c.text, ...(WEB ? { outlineStyle: "none" } : {}) } as object} /> : null}
            <Pressable role="button" aria-label={`${tw("Remove property")} ${p.name}`} onPress={() => put("props", removeProp(row.props, i))} style={{ paddingHorizontal: theme.space(1) }}><Text style={{ color: c.muted }} aria-hidden>✕</Text></Pressable>
          </View>))}
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: theme.space(1), minHeight: ROW_H }}>
          <Small label={tw("Add a property")} on={() => setAdding(!adding)}><Text style={{ color: c.muted, fontSize: theme.size.sm }}>+ {tw("Add a property")}</Text></Small>
          {adding ? hidden.map((p) => <Small key={p.key} label={`${tw("Add a property")}: ${tw(p.label)}`} on={() => { setOpen(p.key); setAdding(false); }}><Text style={{ color: c.text, fontSize: theme.size.sm }}>{tw(p.label)}</Text></Small>) : null}
        </View>
        {adding ? (
          <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: theme.space(1) }}>
            <TextInput aria-label={tw("Property name")} value={np.name} onChangeText={(name) => setNp({ ...np, name })} placeholder={tw("Property name")} placeholderTextColor={c.muted} style={{ minWidth: NAME_W, color: c.text, ...(WEB ? { outlineStyle: "none" } : {}) } as object} />
            {PROP_TYPES.map((k) => <Pressable key={k.type} role="button" aria-label={`${tw("Type")}: ${tw(k.label)}`} aria-pressed={np.type === k.type} onPress={() => setNp({ ...np, type: k.type })} style={{ paddingHorizontal: theme.space(2), minHeight: PILL_H, justifyContent: "center", borderRadius: theme.round.sm, backgroundColor: np.type === k.type ? c.raised : "transparent" }}><Text style={{ color: c.text, fontSize: theme.size.sm }}>{tw(k.label)}</Text></Pressable>)}
            {np.type === "select" ? <TextInput aria-label={tw("Options, separated by commas")} value={np.opts} onChangeText={(opts) => setNp({ ...np, opts })} placeholder={tw("Options, separated by commas")} placeholderTextColor={c.muted} style={{ minWidth: OPTS_W, color: c.text, ...(WEB ? { outlineStyle: "none" } : {}) } as object} /> : null}
            <Small label={tw("Add")} on={() => { put("props", addProp(row.props, np.name, np.type, np.opts)); setNp({ name: "", type: "text", opts: "" }); setAdding(false); }} />
          </View>) : null}
      </View>
      {migrated && !dbOnly ? ( // the page is chunks of text (each its own editor) with a database view between them where the blocks hold one
        <View style={{ paddingHorizontal: narrow ? 0 : theme.space(3) }}>
          {segs.map((g, k) => g.db === undefined ? (
            <View key={`t${g.key}`} style={{ height: Math.max(segs.length === 1 ? 160 : 80, tall[g.key!] ?? 0) }}>
              <BlockEditor key={`${row.id}:${g.key}`} doc={`${row.id}:${g.key}`} value={kids.slice(g.from, g.to)} onChange={(b) => save([...kids.slice(0, g.from), ...b, ...kids.slice(g.to)])} onUndo={undo} pages={pages} readOnly={false} label={g.n ? `${tw("Page content")} ${g.n + 1}` : tw("Page content")} onOpen={openPage}
                onEdge={(dir) => foci.current[g.n + (dir === "next" ? 1 : -1)]?.(dir === "next" ? "start" : "end")} onHeight={(h) => setTall((t) => (t[g.key!] === h ? t : { ...t, [g.key!]: h }))} focus={{ get current() { return foci.current[g.n] ?? null; }, set current(f) { foci.current[g.n] = f; } }} />
            </View>) : (
            <View key={kids[g.db].id}>
              <View style={{ height: 420 }}>{dbView(g.db)}</View>
              <RemoveDb rows={rowsIn(kids[g.db])} on={() => drop(kids[g.db!].id)} />
            </View>))}
          <View style={{ flexDirection: "row", paddingHorizontal: narrow ? theme.space(2) : theme.space(8) }}><Small label={tw("Add a database")} on={append}><Text style={{ color: c.muted, fontSize: theme.size.sm }}>+ {tw("Database")}</Text></Small></View>
        </View>) : null}
      {dbOnly ? <View style={{ flex: 1 }}>{dbView(0)}</View> : null}
      </View>
      </Shell>
      <Over at={innerAt} close={() => setInner("")} view={dbView} />
    </View>
  );
}

/** `DocPage`: `list` (a data path, "/pages"), `note` (the note's id, bound), `onOpenPage` (an action that gets `id`, for a mention). Draws nothing for an id the list lacks. */
export const DocPage: ComponentRenderer = ({ def, node }) => {
  const list = String(def.list ?? ""), id = node.string(def.note), rows = node.resolve({ "@path": list }) as Row[] | undefined, at = Array.isArray(rows) ? rows.findIndex((r) => r.id === id) : -1;
  if (at < 0 || !rows) return <View style={[{ flex: 1, padding: theme.space(4) }, node.style]} {...node.a11y}><Text style={{ color: c.muted }}>{tw("Nothing here yet")}</Text></View>;
  return <View style={[{ flex: 1 }, node.style]} {...node.a11y}><Page key={rows[at]?.id} node={node} list={list} at={at} row={rows[at]} def={def} /></View>;
};

