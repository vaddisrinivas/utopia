// `GridLayout` (ADR 0079; ADR 0060 for what Home does with it): cells on a 4, 8 or 12 column grid. `items` is a bound list of `{id, label, cols, rows}` (a cell spans `cols` x `rows` phone-scale cells; `full: true` runs the whole width),
// `template` the component each item draws in its own scope. With `edit` a tap selects a cell (the item is written to the bound `selected`; the template can read `/…/id`) and a drag moves it: the `onMove` action runs with
// `$event.id` (the cell) and `$event.to` (the cell it was dropped on). `bar` is a component drawn over the selected cell (in its scope): resizing, removing and Undo are the app's own actions; the grid only lays out, selects and drags.
import { useLayoutEffect, useMemo, useRef, useState, type ComponentRef } from "react";
import { PanResponder, Pressable, useWindowDimensions, View } from "react-native";
import { colsFor, pack, slotAt, type Cell } from "@utopia/blocks/cells";
import { w as tw } from "./host";
import { WidgetBox } from "./embed";
import type { ComponentRenderer } from "./Surface";
import { theme } from "@utopia/theme/theme";

const GAP = 8;
type Item = Cell & { label?: string };

export const GridLayout: ComponentRenderer = ({ def, node }) => {
  const raw = node.resolve(def.items), items = useMemo(() => (Array.isArray(raw) ? raw : []) as Item[], [raw]), rows = node.rows({ componentId: def.template, path: (def.items as { "@path": string })["@path"] });
  const editing = node.bool(def.edit), sel = (node.resolve(def.selected) as { id?: string } | undefined)?.id ?? "", [width, setWidth] = useState(0), root = useRef<ComponentRef<typeof View>>(null), big = Math.max(1, useWindowDimensions().fontScale || 1); // `big`: the text size chosen in the phone's settings; a cell grows with its words, and from 1.6 on a phone it takes the whole width
  useLayoutEffect(() => setWidth(root.current?.offsetWidth ?? 0), []); // known before the first draw: else what comes below is drawn in the grid's place first
  const cols = colsFor(width), colW = width ? (width - GAP * (cols - 1)) / cols : 0, rowH = Math.round(Math.max(colW * 0.85, cols <= 4 ? 132 : 0) * big); // rows are shorter than columns are wide: a cell is a card, not a square of empty space
  const runs = useMemo(() => pack(big >= 1.6 && cols <= 4 ? items.map((c) => ({ ...c, cols: 4 })) : items, cols), [items, cols, big]), at = (id: string) => items.findIndex((x) => x.id === id);
  const pick = (id: string) => node.write(def.selected, sel === id ? {} : items[at(id)]);
  const bar = (id: string) => (editing && sel === id && def.bar ? <View style={{ position: "absolute", top: 0, right: 0, zIndex: 2, backgroundColor: theme.color.surface, borderBottomLeftRadius: theme.round.lg, borderTopRightRadius: theme.round.lg }}>{node.rows({ componentId: def.bar, path: (def.items as { "@path": string })["@path"] })?.row(at(id))}</View> : null); // the app's own bar of actions on the selected cell
  // Outside edit mode a cell is a plain View: a disabled Pressable around it swallowed the presses of the buttons inside (widgets never fired)
  const shell = (id: string, body: unknown, style?: object) => !editing ? (
    <View key={id} style={[{ borderRadius: theme.round.lg }, style]}>{body as never}</View>
  ) : (
    <Pressable key={id} role="group" aria-label={`${tw("Select")} ${items[at(id)]?.label ?? ""}`} aria-current={sel === id} disabled={!editing} onPress={() => pick(id)} style={[{ borderRadius: theme.round.lg, borderWidth: editing ? 2 : 0, borderColor: sel === id ? theme.color.accent : "transparent" }, style]}>{body as never}{bar(id)}</Pressable>
  );
  const pan = (id: string, centre: { x: number; y: number }, centres: { id: string; x: number; y: number }[]) => PanResponder.create({
    onMoveShouldSetPanResponder: (_e, g) => editing && Math.abs(g.dx) + Math.abs(g.dy) > 8,
    onPanResponderRelease: (_e, g) => {
      const target = centres[Math.min(slotAt(centres, centre.x + g.dx, centre.y + g.dy), centres.length - 1)];
      pick(id);
      if (target && target.id !== id) node.dispatch(def.onMove, undefined, { id, to: target.id });
    },
  }).panHandlers;
  return (
    <View ref={root} style={[{ gap: GAP }, node.style]} {...node.a11y} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      {width === 0 ? null : runs.map((r, i) => {
        if (r.kind === "full") return shell(r.id, rows?.row(at(r.id)));
        const centres = r.items.map((it) => ({ id: it.id, x: it.x * (colW + GAP) + (it.w * (colW + GAP)) / 2, y: it.y * (rowH + GAP) + (it.h * (rowH + GAP)) / 2 }));
        return (
          <View key={i} style={{ height: r.rows * rowH + (r.rows - 1) * GAP }}>
            {r.items.map((it, k) => {
              const box = { w: it.w * colW + (it.w - 1) * GAP, h: it.h * rowH + (it.h - 1) * GAP };
              return (
                <View key={it.id} {...(editing ? pan(it.id, centres[k], centres) : {})} style={{ position: "absolute", left: it.x * (colW + GAP), top: it.y * (rowH + GAP), width: box.w, height: box.h }}>
                  {shell(it.id, <WidgetBox.Provider value={box}>{rows?.row(at(it.id))}</WidgetBox.Provider>, { width: box.w, height: box.h })}
                </View>
              );
            })}
          </View>
        );
      })}
    </View>
  );
};
