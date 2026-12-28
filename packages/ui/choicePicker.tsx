// ChoicePicker, kept out of the frozen core (core-fitness ratchets, ADR 0090). The core hands in its look through `deps`,
// read at render time (the core's style sheet is defined after this is created).
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Pressable, ScrollView, Text as RNText, TextInput, View, type HostInstance, type ViewStyle } from "react-native";
import { theme } from "@utopia/theme/theme";
/** The few node members the picker reads; the core hands in its own NodeApi (this package never imports the core: ui sits below it). */
type Node = { resolve: (v: unknown) => unknown; string: (v: unknown) => string; write: (path: unknown, v: unknown) => void; style?: ViewStyle; a11y?: object };

type Deps<N> = {
  s: Record<string, object>; c: typeof theme.color; web: boolean; tw: (t: string) => string;
  body: () => object; useAccent: () => { accent: string; accentText: string };
  Label: (p: { text: string }) => ReactNode; Errors: (p: { node: N }) => ReactNode;
  Lead: (p: { icons?: boolean; text: string; style?: unknown }) => ReactNode;
};

export const makeChoicePicker = <N extends Node>(deps: () => Deps<N>) => ({ def, node }: { def: Record<string, unknown>; node: N }) => {
  const { s, c, web, tw, body, useAccent, Label, Errors, Lead } = deps();
  const [filter, setFilter] = useState(""), [open, setOpen] = useState(false), { accent, accentText } = useAccent();
  const multiple = def.variant === "multipleSelection", menu = def.displayStyle === "menu"; // menu: one row showing the pick; the options open under it (long lists)
  const raw = node.resolve(def.value);
  const selected = Array.isArray(raw) ? raw.filter((v) => v != null).map(String) : typeof raw === "string" ? [raw] : [];
  const bound = node.resolve(def.options); // options may also come from data: {"@path": "/somewhere"} → [{label, value}] or plain strings
  const options = ((Array.isArray(def.options) ? def.options : Array.isArray(bound) ? bound : []) as unknown[]).map((o) => (o !== null && typeof o === "object" ? o : { label: o, value: o }) as { label?: unknown; value?: unknown }); // a list of names is its own labels
  for (const v of selected) if (v && !options.some((o) => String(o.value) === v)) options.push({ label: v, value: v }); // typed before it was a choice: still shown and pickable
  const visible = options.filter((o) => !filter || node.string(o.label).toLowerCase().includes(filter.toLowerCase()));
  const toggle = (v: string) =>
    (node.write(def.value, multiple ? (selected.includes(v) ? selected.filter((x) => x !== v) : [...selected, v]) : [v]), !multiple && setOpen(false));
  const chips = visible.map((o) => {
    const v = String(o.value);
    const on = selected.includes(v);
    return (
      <Pressable key={v} role={multiple ? "checkbox" : "radio"} aria-checked={on} onPress={() => toggle(v)} style={({ pressed }) => [s.chip, web && s.glide, on && { backgroundColor: accent, borderColor: accent }, pressed && { opacity: 0.8 }]}>
        <Lead icons text={node.string(o.label)} style={[body(), on && { color: accentText }]} />
      </Pressable>
    );
  });
  const root = useRef<HostInstance>(null);
  useEffect(() => { // menu popup closes on Escape or a press outside it
    if (!web || !menu || !open) return;
    const away = (e: Event) => { const el = root.current as unknown as HTMLElement | null; if (el && e.target instanceof Node && !el.contains(e.target)) setOpen(false); };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && (e.preventDefault(), setOpen(false));
    document.addEventListener("pointerdown", away); document.addEventListener("keydown", esc, true);
    // react-native-web stacks every box on its own, so the list's own zIndex stays inside its row and later content paints over it: raise the boxes around it, up to the scrolling page.
    const raised: [HTMLElement, string][] = [];
    for (let n = (root.current as unknown as HTMLElement | null)?.parentElement; n && !/auto|scroll/.test(getComputedStyle(n).overflowY); n = n.parentElement) raised.push([n, n.style.zIndex]), (n.style.zIndex = "50");
    return () => { document.removeEventListener("pointerdown", away); document.removeEventListener("keydown", esc, true); for (const [n, z] of raised) n.style.zIndex = z; };
  }, [menu, open]);
  const rows = visible.map((o) => {
    const v = String(o.value), on = selected.includes(v);
    return (
      <Pressable key={v} role="option" aria-selected={on} onPress={() => toggle(v)} style={({ pressed }) => [s.row, { alignSelf: "stretch", minHeight: theme.minTarget, paddingHorizontal: theme.space(3), alignItems: "center", gap: theme.space(2) }, on && { backgroundColor: accent }, pressed && { opacity: 0.8 }]}>
        <RNText style={[body(), { width: 16 }, on && { color: accentText }]}>{on ? "✓" : ""}</RNText>
        <Lead icons text={node.string(o.label)} style={[body(), on && { color: accentText }]} />
      </Pressable>
    );
  });
  return (
    <View ref={root} style={[s.field, node.style, menu && open && { zIndex: 50 }]} role={multiple || menu ? "group" : "radiogroup"} aria-label={node.string(def.label) || undefined} {...node.a11y}>
      <Label text={node.string(def.label)} />
      {def.filterable === true ? (
        <TextInput value={filter} onChangeText={setFilter} placeholder={tw("Filter…")} placeholderTextColor={c.muted} style={s.input} />
      ) : null}
      {menu ? <Pressable role="button" aria-expanded={open} onPress={() => setOpen(!open)} style={[s.input, s.row, { justifyContent: "space-between", minHeight: theme.minTarget }]}><RNText style={body()}>{options.filter((o) => selected.includes(String(o.value))).map((o) => node.string(o.label)).join(", ") || tw("Choose…")}</RNText><RNText style={body()}>{open ? "▴" : "▾"}</RNText></Pressable> : null}
      {menu && open ? <View role={"listbox" as never} aria-multiselectable={multiple} {...({ dataSet: { escape: "1" } } as object)} style={[s.input, { position: "absolute", top: "100%", left: 0, right: 0, minWidth: 220, maxHeight: web ? ("min(360px, 60vh)" as unknown as number) : 360, padding: 0, zIndex: 50, ...theme.elevation(3), backgroundColor: c.bg } as object]}><ScrollView keyboardShouldPersistTaps="handled">{rows.length ? rows : <RNText style={s.caption}>{tw("None")}</RNText>}</ScrollView></View> : null}
      {!menu ? <View style={[s.row, s.wrap]}>{chips.length ? chips : <RNText style={s.caption}>{tw("None")}</RNText>}</View> : null}{/* every choice shows, wrapping: nothing scrolls sideways (owner's rule) */}
      <Errors node={node} />
    </View>
  );
};
