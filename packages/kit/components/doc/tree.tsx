// `Tree` (ADR 0079): a list of rows as a nested outline, any app's page tree. `parent` names a row's parent id; a caret folds, "+" adds inside. Starred rows repeat under Favourites, and tags and
// folders list as saved views.
import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import type { ComponentRenderer } from "@utopia/core/Surface";
import { theme } from "@utopia/theme/theme";
import { w as tw } from "@utopia/core/host";

const c = theme.paper;
type Row = Record<string, unknown> & { id: string; title?: string; icon?: string; tags?: string[]; folder?: string; pinned?: boolean; parent?: string; trashed?: boolean; archived?: boolean };
type Only = { kind: "tag" | "folder"; v: string } | null;
const tagged = (r: Row, by: Only) => !!by && (by.kind === "tag" ? (r.tags ?? []).includes(by.v) : r.folder === by.v);
type Leaf = { row: Row; at: number; kids: Leaf[] };
/** `Tree`: Favourites (starred rows), then the rows, sub-rows nested under their parent (`parent` is a row's id, "" for a top row). A caret folds a page; "+" adds a page inside it.
 * `list` the notes (a data path), `selected` the open note's id, `onOpen` and `onAdd` actions (their context reads the row: `{"@path": "id"}`). Trashed and archived notes are not shown. */
export const Tree: ComponentRenderer = ({ def, node }) => {
  const list = String(def.list ?? ""), all = (node.resolve({ "@path": list }) as Row[] | undefined) ?? [], sel = node.string(def.selected);
  const [shut, setShut] = useState<ReadonlySet<string>>(new Set()), [view, setView] = useState<Only>(null);
  const live = all.map((row, at) => ({ row, at })).filter((x) => !x.row.trashed && !x.row.archived);
  const byParent = new Map<string, Leaf[]>(), ids = new Set(live.map((x) => x.row.id));
  for (const x of live) { const p = x.row.parent && ids.has(String(x.row.parent)) && x.row.parent !== x.row.id ? String(x.row.parent) : ""; byParent.set(p, [...(byParent.get(p) ?? []), { ...x, kids: [] }]); }
  const grow = (l: Leaf, seen: Set<string>): Leaf => ({ ...l, kids: seen.has(l.row.id) ? [] : (byParent.get(l.row.id) ?? []).map((k) => grow(k, new Set([...seen, l.row.id]))) });
  const roots = (byParent.get("") ?? []).map((l) => grow(l, new Set())), favs = live.filter((x) => x.row.pinned);
  const go = (a: unknown, at: number) => node.dispatch(a, { path: { "@path": list }, index: at });
  const line = (l: Leaf, depth: number, key: string): React.ReactNode => {
    const open = !shut.has(l.row.id), again = key.startsWith("f/") ? `, ${tw("Favourites")}` : ""; // a favourite is listed twice: its names say which one
    return (
      <View key={key}>
        <View role="listitem" aria-level={depth + 1} style={{ flexDirection: "row", alignItems: "center", paddingLeft: depth * 16, minHeight: 32, borderRadius: theme.round.sm, backgroundColor: l.row.id === sel ? c.accentSoft : "transparent" }}>
          {l.kids.length ? <Pressable role="button" aria-label={`${open ? tw("Close toggle") : tw("Open toggle")} ${l.row.title || tw("Untitled")}`} onPress={() => setShut((s) => { const n = new Set(s); if (!n.delete(l.row.id)) n.add(l.row.id); return n; })} style={{ width: theme.minTarget, minHeight: theme.minTarget, alignItems: "center", justifyContent: "center" }}><Text style={{ color: c.muted }} aria-hidden>{open ? "▾" : "▸"}</Text></Pressable> : <View style={{ width: theme.minTarget }} />}
          <Pressable role="button" aria-label={(l.row.title || tw("Untitled")) + again} onPress={() => go(def.onOpen, l.at)} style={{ flex: 1, minHeight: theme.minTarget, justifyContent: "center", flexDirection: "row", alignItems: "center", gap: theme.space(2) }}>
            <Text aria-hidden style={{ fontSize: theme.size.md }}>{l.row.icon || "📄"}</Text>
            <Text numberOfLines={1} style={{ flex: 1, color: c.text, fontSize: theme.size.md }}>{l.row.title || tw("Untitled")}</Text>
          </Pressable>
          {def.onAdd ? <Pressable role="button" aria-label={`${tw("Add a page inside")} ${l.row.title || tw("Untitled")}${again}`} onPress={() => go(def.onAdd, l.at)} style={{ width: theme.minTarget, minHeight: theme.minTarget, alignItems: "center", justifyContent: "center" }}><Text style={{ color: c.muted }} aria-hidden>+</Text></Pressable> : null}
        </View>
        {open ? l.kids.map((k) => line(k, depth + 1, `${key}/${k.row.id}`)) : null}
      </View>
    );
  };
  const count = (of: (r: Row) => string[]) => { const m = new Map<string, number>(); for (const x of live) for (const v of of(x.row)) m.set(v, (m.get(v) ?? 0) + 1); return [...m].sort((a, b) => a[0].localeCompare(b[0])); };
  const tags = count((r) => r.tags ?? []), folders = count((r) => (r.folder ? [r.folder] : [])), found = live.filter((x) => tagged(x.row, view)), hits = found.length ? found : null; // its last page lost the tag: no filter, as its button is gone too
  const saved = (kind: "tag" | "folder", rows: [string, number][]) => rows.length ? <>{head(kind === "tag" ? tw("Tags") : tw("Folders"))}{rows.map(([v, n]) => {
    const on = view?.kind === kind && view.v === v;
    return <Pressable key={`${kind}/${v}`} role="button" aria-pressed={on} aria-label={`${kind === "tag" ? tw("Tag") : tw("Folder")}: ${v}`} onPress={() => setView(on ? null : { kind, v })} style={{ flexDirection: "row", alignItems: "center", gap: theme.space(2), minHeight: theme.minTarget, paddingHorizontal: theme.space(2), borderRadius: theme.round.sm, backgroundColor: on ? c.accentSoft : "transparent" }}>
      <Text aria-hidden style={{ color: c.muted }}>{kind === "tag" ? "#" : "▸"}</Text><Text numberOfLines={1} style={{ flex: 1, color: c.text, fontSize: theme.size.sm }}>{v}</Text><Text style={{ color: c.muted, fontSize: theme.size.xs }}>{n}</Text>
    </Pressable>; })}</> : null;
  const head = (t: string) => <Text role="heading" aria-level={3} style={{ color: c.muted, fontSize: theme.size.xs, fontWeight: "600", paddingTop: theme.space(2) }}>{t}</Text>;
  return (
    <View role="list" aria-label={tw("Pages")} style={[{ gap: 1 }, node.style]} {...node.a11y}>
      {favs.length ? <>{head(tw("Favourites"))}{favs.map((x) => line({ ...x, kids: [] }, 0, `f/${x.row.id}`))}</> : null}
      {head(tw("Pages"))}
      {hits ? hits.map((x) => line({ ...x, kids: [] }, 0, `h/${x.row.id}`)) : roots.map((r) => line(r, 0, r.row.id))}
      {(hits ?? roots).length ? null : <Text style={{ color: c.muted, paddingVertical: theme.space(2) }}>{tw("Nothing here yet")}</Text>}
      {saved("tag", tags)}
      {saved("folder", folders)}
    </View>
  );
};
