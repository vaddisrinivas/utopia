// Settings › Apps (ADR 0029): every installed app as one compact row: icon, name, "size · shared with N · last opened", a chevron.
// Tapping a row opens that app's settings page, where Clear data and Remove live. "Select" (or a long press, or Cmd/Ctrl-click) lets you
// pick several and remove or clear them with one confirmation; Undo puts them all back with their data.
import { router } from "expo-router";
import { useEffect, useMemo, useReducer, useRef, useState } from "react";
import { Pressable, Switch, Text, View } from "react-native";
import { glyph } from "../renderer/kit";
import { theme } from "../renderer/theme";
import { Btn, Card, Empty, Field, H, Muted, Row, Sheet, toast } from "../renderer/ui";
import { openedAt } from "../utopia/appsettings";
import { library } from "../utopia/device";
import { isGameApp } from "../games/entry";
import { people } from "../utopia/shared";
import { AppIcon } from "./AppIcon";
import { nm, w } from "./strings/localize";
import { listen, removeMany, resetMany } from "./undo";

const { color: c, size: ts, space: sp } = theme;
const SORTS = ["Name", "Size", "Recently used"] as const;
type Sort = (typeof SORTS)[number];
const DAY = 86_400_000;

/** A size in the unit it reads best in. */
export const bytesText = (n: number) => (n < 1024 * 1024 ? `${Math.max(1, Math.ceil(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);
const sizeOf = (id: string) => JSON.stringify(library.get(id) ?? {}).length + JSON.stringify(library.data(id) ?? {}).length;
const usedText = (at: number) => {
  if (!at) return w("Not opened here yet");
  const d = Math.floor((Date.now() - at) / DAY);
  return d <= 0 ? w("Opened today") : d === 1 ? w("Opened yesterday") : w("Opened {n} days ago", { n: d });
};
/** System apps: the hidden ones that hold a game's saves. They can't be selected or removed from here. */
const isSystem = (id: string) => isGameApp(id);

export function AppsList() {
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const [q, setQ] = useState(""), [sort, setSort] = useState<Sort>("Name"), [sys, setSys] = useState(false);
  const [picking, setPicking] = useState(false), [chosen, setChosen] = useState<string[]>([]), [ask, setAsk] = useState<"remove" | "clear" | null>(null);
  const [room, setRoom] = useState<number | null>(null), last = useRef<number>(-1);
  useEffect(() => listen(redraw), []);
  useEffect(() => {
    const e = (globalThis as { navigator?: { storage?: { estimate?: () => Promise<{ quota?: number }> } } }).navigator?.storage?.estimate;
    void e?.call((globalThis as { navigator: { storage: unknown } }).navigator.storage).then((s) => setRoom(s?.quota ?? null)).catch(() => undefined);
  }, []);
  useEffect(() => {
    if (!picking || typeof document === "undefined") return;
    const key = (e: KeyboardEvent) => e.key === "Escape" && (setPicking(false), setChosen([]));
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [picking]);

  const all = library.all(), shown = all.filter((a) => sys || !isSystem(a.utopia.id));
  const rows = useMemo(() => {
    const term = q.trim().toLowerCase();
    return shown
      .map((a) => ({ a, id: a.utopia.id, name: nm(a), size: sizeOf(a.utopia.id), at: openedAt(a.utopia.id) }))
      .filter((r) => !term || r.name.toLowerCase().includes(term) || r.id.includes(term))
      .sort((x, y) => (sort === "Size" ? y.size - x.size : sort === "Recently used" ? y.at - x.at : 0) || x.name.localeCompare(y.name));
  }, [shown.length, q, sort, sys, all]); // eslint-disable-line react-hooks/exhaustive-deps -- recomputed on every redraw: sizes and stamps change without the list changing
  const total = all.reduce((n, a) => n + sizeOf(a.utopia.id), 0);
  const picked = rows.filter((r) => chosen.includes(r.id)), pickedSize = picked.reduce((n, r) => n + r.size, 0);
  const pickable = rows.filter((r) => !isSystem(r.id));

  const toggle = (id: string, i: number, range: boolean) => {
    if (isSystem(id)) return;
    if (range && last.current >= 0) {
      const [from, to] = [Math.min(last.current, i), Math.max(last.current, i)], ids = rows.slice(from, to + 1).map((r) => r.id).filter((x) => !isSystem(x));
      setChosen((s) => [...new Set([...s, ...ids])]);
    } else setChosen((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
    last.current = i;
  };
  const done = () => (setPicking(false), setChosen([]), (last.current = -1));
  const go = () => {
    const ids = picked.map((r) => r.id), n = ids.length;
    setAsk(null);
    if (ask === "remove") toast(w("Removed {n} apps", { n }), removeMany(ids));
    else toast(w("Cleared data of {n} apps", { n }), resetMany(ids)); // kept: each app's data goes to its History first, and Undo puts all of it back
    done();
  };

  if (!all.length) return <Empty icon="apps" title={w("No apps yet")} note={w("Apps you add show up here, with how much room each takes.")} />;
  return (
    <View style={{ gap: sp(3) }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: sp(3) }}>
        <View style={{ flex: 1 }}>
          <H>{picking ? w("{n} selected", { n: chosen.length }) : w("Apps use {size}", { size: bytesText(total) })}</H>
          {!picking ? <Muted>{room ? w("of {room} this browser allows, across {n} apps", { room: bytesText(room), n: all.length }) : w("across {n} apps", { n: all.length })}</Muted> : null}
        </View>
        {picking ? (
          <View style={{ flexDirection: "row", gap: sp(2) }}>
            <Btn small kind="ghost" label={chosen.length === pickable.length ? w("Select none") : w("Select all")} onPress={() => setChosen(chosen.length === pickable.length ? [] : pickable.map((r) => r.id))} />
            <Btn small label={w("Done")} onPress={done} />
          </View>
        ) : <Btn small label={w("Select")} onPress={() => setPicking(true)} />}
      </View>
      <Field value={q} onChangeText={setQ} placeholder={w("Search your apps")} accessibilityLabel={w("Search your apps")} autoCapitalize="none" />
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: sp(2), alignItems: "center" }} accessibilityRole="radiogroup">
        <Text style={{ color: c.muted, fontSize: ts.sm }}>{w("Sort by")}</Text>
        {SORTS.map((s) => <Btn key={s} small kind={sort === s ? "primary" : "ghost"} label={w(s)} onPress={() => setSort(s)} />)}
      </View>
      <Row title={w("Show system apps")} sub={w("Hidden apps that hold a game's saves")} right={<Switch value={sys} onValueChange={setSys} accessibilityLabel={w("Show system apps")} trackColor={{ true: c.accent, false: c.border }} />} />
      {rows.length ? (
        <Card>
          {rows.map((r, i) => {
            const p = people(library.sharedBase(r.id), library.shareOf(r.id)), on = chosen.includes(r.id), locked = isSystem(r.id);
            const sub = [bytesText(r.size), p.on ? w("shared with {n}", { n: p.count }) : "", usedText(r.at)].filter(Boolean).join(" · ");
            return (
              <Pressable
                key={r.id}
                role="button"
                testID={`app-row-${r.id}`}
                accessibilityLabel={picking ? w("{name}, {state}", { name: r.name, state: on ? w("selected") : w("not selected") }) : undefined} // its visible name and size otherwise, so the spoken name matches what shows
                accessibilityHint={picking ? undefined : w("Opens its settings")}
                accessibilityState={picking ? { checked: on, disabled: locked } : undefined}
                onPress={(e) => {
                  const ev = (e as unknown as { nativeEvent?: { shiftKey?: boolean; metaKey?: boolean; ctrlKey?: boolean } }).nativeEvent ?? {};
                  if (picking || ev.metaKey || ev.ctrlKey || ev.shiftKey) { if (!picking) setPicking(true); toggle(r.id, i, !!ev.shiftKey); }
                  else router.push(`/app/${r.id}/settings` as never);
                }}
                onLongPress={() => { if (!picking) setPicking(true); toggle(r.id, i, false); }}
                style={{ minHeight: 56, flexDirection: "row", alignItems: "center", gap: sp(3), paddingHorizontal: sp(3), paddingVertical: sp(2), borderBottomWidth: i < rows.length - 1 ? 1 : 0, borderBottomColor: c.border, opacity: picking && locked ? 0.4 : 1 }}
              >
                {picking ? glyph(on ? "check-box" : "check-box-outline-blank", 22, on ? c.accent : c.muted) : null}
                <AppIcon app={r.a} size={32} />
                <View style={{ flex: 1 }}>
                  <Text numberOfLines={1} style={{ color: c.text, fontSize: ts.md, fontWeight: "600" }}>{r.name}</Text>
                  <Text numberOfLines={1} style={{ color: c.muted, fontSize: ts.sm }}>{sub}</Text>
                </View>
                {picking ? null : glyph("chevron-right", 20, c.muted)}
              </Pressable>
            );
          })}
        </Card>
      ) : <Muted>{w("No app matches “{q}”.", { q })}</Muted>}
      {picking && chosen.length ? (
        <View style={{ flexDirection: "row", gap: sp(2), flexWrap: "wrap", padding: sp(3), borderRadius: theme.round.md, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border, position: "sticky" as never, bottom: sp(3) }}>
          <Btn kind="danger" label={w("Remove {n} apps", { n: chosen.length })} onPress={() => setAsk("remove")} />
          <Btn kind="default" label={w("Clear data")} onPress={() => setAsk("clear")} />
        </View>
      ) : null}
      <Sheet open={!!ask} onClose={() => setAsk(null)} panel>
        <H>{ask === "remove" ? w("Remove {n} apps?", { n: picked.length }) : w("Clear data of {n} apps?", { n: picked.length })}</H>
        <Muted>{picked.map((r) => r.name).join(", ")}</Muted>
        <Muted>{ask === "remove" ? w("{size} leave this device. Undo brings them back with their data.", { size: bytesText(pickedSize) }) : w("{size} of data goes and each app starts as new. History keeps a copy; Undo puts it back.", { size: bytesText(pickedSize) })}</Muted>
        <Row>
          <Btn label={ask === "remove" ? w("Remove {n} apps", { n: picked.length }) : w("Clear data")} kind="danger" onPress={go} />
          <Btn label={w("Cancel")} kind="ghost" onPress={() => setAsk(null)} />
        </Row>
      </Sheet>
    </View>
  );
}
