// `DocPage` (ADR 0079): one document of a list as a page: a big editable title, an optional icon and cover, property rows under it (they show only once they hold something; "Add a property" lists
// the rest), then the RichEditor on the row's blocks. The document is one row of a list in the data (`list`, the row whose `id` is `id`): its blocks are the row's `children`, its other fields
// (`fields`: tags, folder, colour, favourite…) are its properties. A row saved before it had blocks (only `body` Markdown, a `photo`, rows in `checks`) turns into blocks the first time it opens
// (packages/blocks/noteMd.ts); `body` keeps mirroring the blocks as Markdown for search, widgets and links.
import { createElement, useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, Text, TextInput, View } from "react-native";
import type { Block } from "../../packages/blocks/notion";
import { newId } from "../../packages/runtime/id";
import { blocksToMd, noteBlocks } from "../../packages/blocks/noteMd";
import { theme } from "./theme";
import { DatabasePage } from "./frame";
import { BlockEditor } from "./lazyEditor";
import type { ComponentRenderer, NodeApi } from "./Surface";
import { w as tw } from "../shell/strings/localize";

const c = theme.paper, WEB = typeof document !== "undefined";
type Row = Record<string, unknown> & { id: string; title?: string; icon?: string; tags?: string[]; folder?: string; color?: string; pinned?: boolean; children?: Block[]; body?: string; photo?: string; blocks?: string };
const ICONS = ["📝", "💡", "📌", "✅", "📚", "🗓️", "🛒", "🍝", "✈️", "💼", "🏋️", "🎁"];
const COLORS = c.series.slice(0, 6); // cover colours come from the palette
const PROPS = [{ key: "tags", label: "Tags" }, { key: "folder", label: "Folder" }, { key: "color", label: "Colour" }, { key: "pinned", label: "Favourite" }] as const;
type PropKey = (typeof PROPS)[number]["key"];
const filled = (r: Row, k: PropKey) => (k === "tags" ? (r.tags ?? []).length > 0 : k === "pinned" ? r.pinned === true : !!r[k]);

const Chip = ({ text, off }: { text: string; off?: () => void }) => (
  <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: theme.space(2), borderRadius: theme.round.sm, backgroundColor: c.raised, minHeight: 24 }}>
    <Text style={{ color: c.text, fontSize: theme.size.sm }}>{text}</Text>
    {off ? <Pressable role="button" aria-label={`${tw("Remove")} ${text}`} onPress={off} style={{ paddingLeft: theme.space(1) }}><Text style={{ color: c.muted }} aria-hidden>✕</Text></Pressable> : null}
  </View>
);
const Small = ({ label, on, children }: { label: string; on: () => void; children?: React.ReactNode }) => (
  <Pressable role="button" aria-label={label} onPress={on} style={{ minHeight: 28, justifyContent: "center", paddingHorizontal: theme.space(2), borderRadius: theme.round.sm }}>
    {children ?? <Text style={{ color: c.muted, fontSize: theme.size.sm }}>{label}</Text>}
  </Pressable>
);

function Page({ node, list, at, row, def }: { node: NodeApi; list: string; at: number; row: Row; def: Record<string, unknown> }) {
  const path = (k: string) => ({ "@path": `${list}/${at}/${k}` }), put = (k: string, v: unknown) => node.write(path(k), v);
  const [hover, setHover] = useState(false), [showIcons, setShowIcons] = useState(false), [open, setOpen] = useState<PropKey | null>(null), [adding, setAdding] = useState(false), [tag, setTag] = useState("");
  const checks = (node.resolve({ "@path": "/checks" }) as { id?: string; page?: string; text?: string; done?: boolean }[] | undefined) ?? [];
  const migrated = Array.isArray(row.children);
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
    if (Array.isArray(v) && (b as { "@path"?: string })?.["@path"] === `${list}/${at}/children`) { node.write(path("updated"), new Date().toISOString().slice(0, 19)); node.write(path("body"), v.length < 3000 ? blocksToMd(v as Block[]) : row.body ?? ""); }
  } };
  const pages = (node.resolve({ "@path": list }) as Row[] | undefined ?? []).map((r) => ({ id: r.id, title: r.title ?? "" }));
  const dbOnly = Array.isArray(row.children) && row.children.length === 1 && row.children[0].type === "child_database", wide = dbOnly ? undefined : 860, see = hover || adding || !WEB, shown = PROPS.filter((p) => filled(row, p.key) || open === p.key), hidden = PROPS.filter((p) => !shown.includes(p));
  const openPage = def.onOpenPage ? (id: string) => { const i = (node.resolve({ "@path": list }) as Row[]).findIndex((r) => r.id === id); if (i >= 0) node.dispatch(def.onOpenPage, { path: { "@path": list }, index: i }); } : undefined;
  const title = useRef<React.ComponentRef<typeof TextInput>>(null), foci = useRef<(((at: "start" | "end") => void) | null)[]>([]), [tall, setTall] = useState<Record<number, number>>({});
  const kids = row.children ?? [], segs: { n: number; from: number; to: number; db?: number }[] = [];
  for (let i = 0, from = 0, n = 0; i <= kids.length; i++) if (i === kids.length || kids[i].type === "child_database") { segs.push({ n: n++, from, to: i }); if (i < kids.length) segs.push({ n: -1, from: i, to: i + 1, db: i }); from = i + 1; }
  const dbView = (i: number) => createElement(DatabasePage, { def: { id: `db-${i}`, component: "DatabasePage", database: { path: `${list}/${at}/children/${i}/child_database/database` }, views: { "@path": `${list}/${at}/children/${i}/child_database/views` }, inline: true } as never, node });
  return (
    <View style={{ flex: 1, backgroundColor: c.bg, overflow: "hidden" }} aria-label={tw("Page")} {...(WEB ? ({ onMouseEnter: () => setHover(true), onMouseLeave: () => setHover(false) } as object) : {})}>
      {row.color ? <View style={{ height: 56, backgroundColor: row.color }} aria-hidden /> : null}
      <View style={{ width: "100%", maxWidth: wide, alignSelf: "center", flex: 1 }}>
      <View style={{ paddingHorizontal: theme.space(6), paddingTop: theme.space(6), gap: theme.space(1) }}>
        <View style={{ flexDirection: "row", gap: theme.space(1), minHeight: 28, opacity: see || !row.title ? 1 : 0 }}>
          {!row.icon ? <Small label={tw("Add icon")} on={() => setShowIcons(!showIcons)} /> : null}
          {!row.color ? <Small label={tw("Add cover")} on={() => put("color", COLORS[0])} /> : null}
        </View>
        <View style={{ flexDirection: "row", alignItems: "center", gap: theme.space(2) }}>
          {row.icon ? <Pressable role="button" aria-label={tw("Icon")} onPress={() => setShowIcons(!showIcons)}><Text style={{ fontSize: theme.size.xl }}>{row.icon}</Text></Pressable> : null}
          <TextInput ref={title} aria-label={tw("Title")} value={row.title ?? ""} placeholder={tw("Untitled")} placeholderTextColor={c.muted} onChangeText={(t) => { put("title", t); put("updated", new Date().toISOString().slice(0, 19)); }}
            style={{ flex: 1, color: c.text, fontFamily: theme.paperFont, fontSize: theme.font.h1, fontWeight: "700", paddingVertical: theme.space(1), ...(WEB ? { outlineStyle: "none" } : {}) } as object} />
        </View>
        {showIcons ? (
          <View role="menu" aria-label={tw("Icon")} style={{ flexDirection: "row", flexWrap: "wrap", gap: 2 }}>
            {ICONS.map((i) => <Pressable key={i} role="menuitem" aria-label={i} onPress={() => { put("icon", i); setShowIcons(false); }} style={{ minWidth: 36, minHeight: 36, alignItems: "center", justifyContent: "center" }}><Text style={{ fontSize: theme.size.lg }}>{i}</Text></Pressable>)}
            {row.icon ? <Small label={tw("Remove")} on={() => { put("icon", ""); setShowIcons(false); }} /> : null}
          </View>) : null}
        {shown.map((p) => (
          <View key={p.key} style={{ flexDirection: "row", alignItems: "center", gap: theme.space(2), minHeight: 32, flexWrap: "wrap" }}>
            <Text style={{ width: 90, color: c.muted, fontSize: theme.size.sm }}>{tw(p.label)}</Text>
            {p.key === "tags" ? <>
              {(row.tags ?? []).map((t) => <Chip key={t} text={t} off={() => put("tags", (row.tags ?? []).filter((x) => x !== t))} />)}
              <TextInput aria-label={tw("Add tag")} value={tag} onChangeText={setTag} placeholder={tw("Add tag")} placeholderTextColor={c.muted} onSubmitEditing={() => { const t = tag.trim(); if (t && !(row.tags ?? []).includes(t)) { put("tags", [...(row.tags ?? []), t]); const set = (node.resolve({ "@path": "/tagset" }) as { name?: string }[] | undefined) ?? []; if (!set.some((x) => x.name === t)) node.write({ "@path": "/tagset" }, [...set, { id: newId(), name: t, key: t }]); } setTag(""); }} style={{ color: c.text, minWidth: 80, ...(WEB ? { outlineStyle: "none" } : {}) } as object} />
            </> : null}
            {p.key === "folder" ? <TextInput aria-label={tw("Folder")} value={row.folder ?? ""} onChangeText={(t) => put("folder", t)} placeholder={tw("Folder")} placeholderTextColor={c.muted} style={{ flex: 1, color: c.text, ...(WEB ? { outlineStyle: "none" } : {}) } as object} /> : null}
            {p.key === "color" ? <>{COLORS.map((k) => <Pressable key={k} role="radio" aria-checked={row.color === k} aria-label={k} onPress={() => put("color", k)} style={{ width: 22, height: 22, borderRadius: theme.round.lg, backgroundColor: k, borderWidth: row.color === k ? 2 : 0, borderColor: c.text }} />)}<Small label={tw("Remove")} on={() => { put("color", ""); setOpen(null); }} /></> : null}
            {p.key === "pinned" ? <Pressable role="checkbox" aria-checked={!!row.pinned} aria-label={tw("Favourite")} onPress={() => put("pinned", !row.pinned)} style={{ minHeight: 28, justifyContent: "center" }}><Text style={{ color: c.text }}>{row.pinned ? "★" : "☆"}</Text></Pressable> : null}
          </View>))}
        {hidden.length ? (
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: theme.space(1), minHeight: 28, opacity: see ? 1 : 0 }}>
            <Small label={tw("Add a property")} on={() => setAdding(!adding)}><Text style={{ color: c.muted, fontSize: theme.size.sm }}>+ {tw("Add a property")}</Text></Small>
            {adding ? hidden.map((p) => <Small key={p.key} label={`${tw("Add a property")}: ${tw(p.label)}`} on={() => { setOpen(p.key); setAdding(false); }}><Text style={{ color: c.text, fontSize: theme.size.sm }}>{tw(p.label)}</Text></Small>) : null}
          </View>) : null}
      </View>
      {migrated && !dbOnly ? ( // the page is chunks of text (each its own editor) with a database view between them where the blocks hold one
        <ScrollView style={{ flex: 1 }} contentContainerStyle={{ flexGrow: 1, paddingHorizontal: theme.space(3) }} keyboardShouldPersistTaps="handled">
          {segs.map((g, k) => g.db === undefined ? (
            <View key={`t${g.n}`} style={{ minHeight: segs.length === 1 ? 360 : 80, flex: segs.length === 1 ? 1 : undefined, height: segs.length === 1 ? undefined : Math.max(80, tall[g.n] ?? 0) }}>
              <BlockEditor key={`${row.id}:${g.n}`} value={kids.slice(g.from, g.to)} onChange={(b) => spy.write(path("children"), [...kids.slice(0, g.from), ...b, ...kids.slice(g.to)])} pages={pages} readOnly={false} label={tw("Page content")} onOpen={openPage}
                onEdge={(dir) => foci.current[g.n + (dir === "next" ? 1 : -1)]?.(dir === "next" ? "start" : "end")} onHeight={(h) => setTall((t) => (t[g.n] === h ? t : { ...t, [g.n]: h }))} focus={{ get current() { return foci.current[g.n] ?? null; }, set current(f) { foci.current[g.n] = f; } }} />
            </View>) : (
            <View key={kids[g.db].id} style={{ height: 420 }}>{dbView(g.db)}</View>))}
        </ScrollView>) : null}
      {dbOnly ? <View style={{ flex: 1 }}>{dbView(0)}</View> : null}
      </View>
    </View>
  );
}

/** `DocPage`: `list` (a data path, "/pages"), `note` (the note's id, bound), `onOpenPage` (an action that gets `id`, for a mention). Draws nothing for an id the list lacks. */
export const DocPage: ComponentRenderer = ({ def, node }) => {
  const list = String(def.list ?? ""), id = node.string(def.note), rows = node.resolve({ "@path": list }) as Row[] | undefined, at = Array.isArray(rows) ? rows.findIndex((r) => r.id === id) : -1;
  if (at < 0 || !rows) return <View style={[{ flex: 1, padding: theme.space(4) }, node.style]} {...node.a11y}><Text style={{ color: c.muted }}>{tw("Nothing here yet")}</Text></View>;
  return <View style={[{ flex: 1 }, node.style]} {...node.a11y}><Page node={node} list={list} at={at} row={rows[at]} def={def} /></View>;
};

