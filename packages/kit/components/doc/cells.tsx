// How a database cell reads (ADR 0073 §7, R5): dates as dates (not ISO strings), created/edited times relative, relations as chips of the related pages' titles, people by name,
// select and status as chips in their option's colour. Shared by the table, list and the editable grid.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { AppState, Pressable, Text, TextInput, View } from "react-native";
import { w as tw } from "@utopia/core/host";
import type { Page, PropertySchema, PropertyValue } from "@utopia/blocks/notion";
import { plain, propText } from "@utopia/blocks/notionView";
import type { NodeApi } from "@utopia/core/Surface";
import { HUES } from "./runs";
import { theme } from "@utopia/theme/theme";

const c = theme.paper;
/** `2026-12-15` → "Dec 15, 2026"; with a time → "Dec 15, 2026, 12:37 PM". */
export function fmtDate(iso: string | null | undefined, locale?: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const timed = iso.length > 10;
  return d.toLocaleString(locale, { month: "short", day: "numeric", year: "numeric", ...(timed ? { hour: "numeric", minute: "2-digit" } : { timeZone: "UTC" }) });
}
/** A moment as "5 minutes ago", "yesterday", or the date once it is more than a week back. */
export function fmtWhen(iso: string, now = Date.now(), locale?: string): string {
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return iso;
  const s = Math.round((t - now) / 1000), a = Math.abs(s), rtf = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
  if (a < 60) return rtf.format(0, "second");
  if (a < 3600) return rtf.format(Math.round(s / 60), "minute");
  if (a < 86_400) return rtf.format(Math.round(s / 3600), "hour");
  if (a < 7 * 86_400) return rtf.format(Math.round(s / 86_400), "day");
  return fmtDate(iso, locale);
}
/** The text a cell shows, for the types that are not chips. */
export function cellText(v: PropertyValue | undefined, now = Date.now()): string {
  if (!v) return "";
  if (v.type === "date") return v.date ? fmtDate(v.date.start) + (v.date.end ? ` → ${fmtDate(v.date.end)}` : "") : "";
  if (v.type === "created_time") return fmtWhen(v.created_time, now);
  if (v.type === "last_edited_time") return fmtWhen(v.last_edited_time, now);
  if (v.type === "formula" && v.formula.type === "date") return fmtDate(v.formula.date?.start);
  return propText(v);
}
/** Page id → title across the databases beside this one (relations name pages of other databases). */
export function pageTitles(node: NodeApi, path: string): Map<string, string> {
  const out = new Map<string, string>(), parent = path.replace(/\/[^/]*$/, ""), all = node.resolve({ "@path": parent }) as Record<string, { rows?: Page[]; schema?: { properties?: Record<string, PropertySchema> } }> | undefined;
  for (const db of Object.values(all && typeof all === "object" ? all : {})) {
    const title = Object.values(db?.schema?.properties ?? {}).find((p) => p.type === "title")?.name;
    if (title) for (const r of db.rows ?? []) { const t = r.properties[title]; if (t?.type === "title") out.set(r.id, plain(t.title)); }
  }
  return out;
}
const tint = (name: string | undefined) => { const h = HUES[String(name ?? "default").replace(/_background$/, "")]; return h ? (/^#[0-9a-f]{6}$/i.test(h) ? h + "33" : c.raised) : c.raised; };
const Chip = ({ text, color }: { text: string; color?: string }) => (
  <View style={{ paddingHorizontal: theme.space(2), paddingVertical: 1, borderRadius: theme.round.sm, backgroundColor: tint(color), maxWidth: 180 }}><Text numberOfLines={1} style={{ color: c.text, fontSize: theme.size.sm }}>{text}</Text></View>
);
type Opt = { name: string; color?: string };
/** A cell, read-only: chips for select, status, multi-select, relation and people; text for the rest. */
export function Display({ schema, page, titles, now }: { schema: PropertySchema; page: Page; titles?: Map<string, string>; now?: number }) {
  const v = page.properties[schema.name];
  const chips = (list: { text: string; color?: string }[]) => <View style={{ flex: 1, flexDirection: "row", flexWrap: "wrap", gap: 4, alignItems: "center" }}>{list.map((x, i) => <Chip key={i} {...x} />)}</View>;
  if (!v) return null;
  switch (v.type as string) {
    case "select": case "status": { const o = (v as unknown as Record<string, Opt | null>)[v.type]; return o ? chips([{ text: o.name, color: o.color ?? (schema as unknown as Record<string, { options?: Opt[] }>)[schema.type]?.options?.find((x) => x.name === o.name)?.color }]) : null; }
    case "multi_select": return chips((v as { multi_select: Opt[] }).multi_select.map((o) => ({ text: o.name, color: o.color ?? (schema as unknown as { multi_select?: { options: Opt[] } }).multi_select?.options.find((x) => x.name === o.name)?.color })));
    case "relation": return chips((v as { relation: { id: string }[] }).relation.map((r) => ({ text: titles?.get(r.id) ?? "…" })));
    case "people": return chips((v as { people: { name?: string; id: string; person?: { email?: string } }[] }).people.map((u) => ({ text: u.name ?? u.person?.email ?? u.id })));
    case "checkbox": return <Text style={{ color: c.text }}>{(v as { checkbox: boolean }).checkbox ? "☑" : "☐"}</Text>;
    default: return <Text numberOfLines={1} style={{ flex: 1, color: c.text, fontSize: theme.size.sm }}>{cellText(v, now)}</Text>;
  }
}

const WEB = typeof document !== "undefined";
/** A small text or icon button. */
const Btn = ({ label, on, active, children, small }: { label: string; on: () => void; active?: boolean; children?: ReactNode; small?: boolean }) => (
  <Pressable role="button" aria-label={label} aria-pressed={active} onPress={on} style={{ minHeight: small ? 28 : theme.minTarget, minWidth: small ? 28 : theme.minTarget, paddingHorizontal: theme.space(2), justifyContent: "center", alignItems: "center", borderRadius: theme.round.sm, backgroundColor: active ? c.accentSoft : "transparent" }}>
    {children ?? <Text style={{ color: active ? c.accent : c.muted, fontSize: theme.size.sm, fontWeight: "600" }}>{label}</Text>}
  </Pressable>
);

/** One cell, edited in place by property type. */
export function Cell({ schema, page, set, pick, title, open, titles }: { schema: PropertySchema; page: Page; set: (raw: unknown) => void; pick: () => void; title?: boolean; open?: () => void; titles?: Map<string, string> }) {
  const v = page.properties[schema.name], shown = propText(v), [editing, setEditing] = useState(false), t = schema.type;
  const draft = useRef<string | null>(null), last = useRef({ set, shown }); // typed and not saved yet
  const done = () => { const d = draft.current; draft.current = null; setEditing(false); if (d !== null && d !== shown) set(d); }; // only what was typed: the box may hold an older text, and Android's blur has none
  useLayoutEffect(() => { last.current = { set, shown }; });
  useEffect(() => { const keep = () => { if (draft.current !== null && draft.current !== last.current.shown) last.current.set(draft.current); }, away = AppState.addEventListener("change", keep); return () => (away.remove(), keep()); }, []); // taken away while open (Back), or the app left, which may be closed next: no blur comes first
  if (t === "checkbox") return <Pressable role="checkbox" aria-checked={v?.type === "checkbox" && v.checkbox} aria-label={schema.name} onPress={() => set(!(v?.type === "checkbox" && v.checkbox))} style={{ flex: 1, minHeight: 32, justifyContent: "center" }}><Text style={{ color: c.text }}>{v?.type === "checkbox" && v.checkbox ? "☑" : "☐"}</Text></Pressable>;
  if (t === "select" || t === "status" || t === "multi_select") {
    return <Pressable role="button" aria-label={`${schema.name}: ${shown || tw("Empty")}`} onPress={pick} style={{ flex: 1, minHeight: 32, justifyContent: "center" }}><Display schema={schema} page={page} titles={titles} /></Pressable>;
  }
  const typed = ["title", "rich_text", "number", "date", "url", "email", "phone_number"].includes(t);
  if (!typed) return <View style={{ flex: 1, minHeight: 32, justifyContent: "center" }}><Display schema={schema} page={page} titles={titles} /></View>;
  if (editing) return <TextInput autoFocus defaultValue={shown} aria-label={schema.name} onChangeText={(x) => void (draft.current = x)} onBlur={done} onSubmitEditing={done} style={{ flex: 1, minHeight: 32, color: c.text, padding: 0, ...(WEB ? { outlineStyle: "none" } : {}) } as object} />;
  return (
    <View style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 4 }}>
      <Pressable role="button" aria-label={title ? shown || tw("Untitled") : `${schema.name}: ${shown || tw("Empty")}`} onPress={() => (title && open ? open() : setEditing(true))} style={{ flex: 1, minHeight: 32, justifyContent: "center" }}>{title || !shown ? <Text numberOfLines={1} style={{ color: shown ? c.text : c.muted, fontSize: theme.size.sm, fontWeight: title ? "600" : "400" }}>{shown || (title ? tw("Untitled") : "")}</Text> : <Display schema={schema} page={page} />}</Pressable>
      {title ? <Btn small label={tw("Edit title")} on={() => setEditing(true)}><Text style={{ color: c.muted }} aria-hidden>✎</Text></Btn> : null}
    </View>
  );
}
