// field-suggest: a TextField with `suggest` (a bound list of strings, or of rows with `suggestKey`) offers matching values as you type, drawn as the WAI-ARIA combobox
// with a listbox: ArrowDown/ArrowUp move through the options, Enter or a tap takes one, Escape closes. `suggestMax` (default 6) caps the list. Picking writes the field and runs its `action`.
import { useId, useRef, useState, type ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import { suggestions } from "@utopia/blocks/suggest";
import type { ComponentRenderer } from "./Surface";
import { theme } from "@utopia/theme/theme";

const c = theme.color;
type Def = Parameters<ComponentRenderer>[0]["def"];
type Node = Parameters<ComponentRenderer>[0]["node"];
type Key = { nativeEvent: { key: string }; preventDefault?: () => void };

/** Props for the field's TextInput (`input`), its focus and blur (`focus`, `blur`), and the options to draw under it (`list`). Inert without `suggest`. */
export function useSuggest(def: Def, node: Node, value: string, onPick: () => void): { input: Record<string, unknown>; focus: () => void; blur: () => void; list: ReactNode } {
  const id = useId(), [on, setOn] = useState(false), [at, setAt] = useState(-1), [shut, setShut] = useState(""), late = useRef<ReturnType<typeof setTimeout> | null>(null);
  const live = def.suggest !== undefined, found = live ? suggestions(node.resolve(def.suggest), typeof def.suggestKey === "string" ? def.suggestKey : undefined, value, node.number(def.suggestMax) ?? 6) : [];
  const open = on && found.length > 0 && shut !== value, at0 = Math.min(at, found.length - 1);
  const take = (v: string) => { node.write(def.value, v); setShut(v); setAt(-1); onPick(); };
  if (!live) return { input: {}, focus: () => undefined, blur: () => undefined, list: null };
  const key = (e: Key) => {
    const k = e.nativeEvent.key, move = k === "ArrowDown" ? 1 : k === "ArrowUp" ? -1 : 0;
    if (move && found.length) { e.preventDefault?.(); setShut(""); setOn(true); setAt(open ? (at0 + 1 + move + found.length + 1) % (found.length + 1) - 1 : move > 0 ? 0 : found.length - 1); }
    else if (k === "Enter" && open && at0 >= 0) { e.preventDefault?.(); take(found[at0]); }
    else if (k === "Escape" && open) { e.preventDefault?.(); setShut(value); }
  };
  return {
    input: { role: "combobox", "aria-autocomplete": "list", "aria-expanded": open, "aria-controls": `${id}-list`, "aria-activedescendant": open && at0 >= 0 ? `${id}-${at0}` : undefined, onKeyPress: key },
    focus: () => (late.current && clearTimeout(late.current), setOn(true)),
    blur: () => void (late.current = setTimeout(() => setOn(false), 150)), // after a tap on an option has landed
    list: open ? (
      <View nativeID={`${id}-list`} {...({ role: "listbox" } as object)} aria-label={node.string(def.label)} style={{ borderWidth: 1, borderColor: c.border, borderRadius: theme.round.md, backgroundColor: c.surface, overflow: "hidden" }}>
        {found.map((v, i) => (
          <Pressable key={v} nativeID={`${id}-${i}`} role="option" aria-selected={i === at0} onPress={() => take(v)} style={({ hovered }: { pressed: boolean; hovered?: boolean }) => ({ minHeight: theme.minTarget, justifyContent: "center", paddingHorizontal: theme.space(3), backgroundColor: i === at0 || hovered ? c.raised : "transparent" })}>
            <Text numberOfLines={1} style={{ color: c.text, fontSize: theme.size.md }}>{v}</Text>
          </Pressable>
        ))}
      </View>
    ) : null,
  };
}
