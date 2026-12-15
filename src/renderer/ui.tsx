import { createContext, useEffect, useMemo, useState, type ReactNode } from "react";
/** Whether the wide-screen sidebar is showing (set by app/_layout): screens then leave out what it already offers. */
export const SideNav = createContext(false);
import { useReduceMotion } from "./motion";
import { Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions, type StyleProp, type TextInputProps, type ViewStyle } from "react-native";
import QRCode from "react-native-qrcode-svg";
import { qrFrames } from "../../packages/blocks/qr";
import { glyph, looksLikeGlyph } from "./glyph";
import { palettes, readable, appColor, theme } from "./theme";
import { IconTile, Panel } from "./panel";
import { lh } from "../shell/strings";
import { isTV } from "../../packages/device/tv";

import { w } from "../shell/strings/localize";
/**
 * The shell's one kit (apps themselves render through A2UI). Screens build from these and the tokens in theme.ts.
 * Feedback, one rule: `toast` says something is done (with Undo when it took something away); a field's error is
 * text under that field; a failure that needs you is a `Banner` where it happened. Destructive actions ask first (`ask`).
 * Icons are one set (Material Design Icons), through `glyph`; emoji only ever as a person's own words.
 */
const { color: c, size: t, round: r, space: s, fontFamily: f } = theme;

/** A pill button: optional icon (e.g. "settings") and/or label. `small` for chips. */
/** `a11y` names a button that shows only an icon (or an emoji) for screen readers. */
export const Btn = ({ label = "", icon, a11y, onPress, kind = "default", disabled, small, testID }: { label?: string; icon?: string; a11y?: string; onPress: () => void; kind?: "primary" | "default" | "ghost" | "danger"; disabled?: boolean; small?: boolean; testID?: string }) => {
  const color = kind === "primary" ? c.accentText : kind === "danger" ? c.danger : c.text, still = useReduceMotion();
  return (
  <Pressable
    role="button"
    testID={testID}
    onPress={onPress}
    disabled={disabled}
    accessibilityLabel={a11y || label || icon}
    hitSlop={small ? s(1.5) : undefined} // a small one still takes a 44 pt tap
    style={({ pressed }) => ({
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center", // stretched full width (a sheet's main button), its label stays in the middle
      gap: s(2),
      opacity: disabled ? 0.4 : pressed ? 0.7 : 1,
      ...(pressed && !still && { transform: [{ scale: 0.97 }] }), // a press you can feel; none with reduced motion
      minHeight: theme.minTarget, // a small one is small in look, never in reach
      paddingVertical: s(small ? 2 : 3),
      paddingHorizontal: s(small ? 3 : 4),
      paddingLeft: s((small ? 3 : 4) - (icon && label ? 1 : 0)), // an icon reads as space: a little less on its side
      borderRadius: r.pill,
      backgroundColor: kind === "primary" ? c.accent : kind === "ghost" ? "transparent" : c.raised,
      borderWidth: kind === "ghost" ? 1 : 0,
      borderColor: c.border,
    })}
  >
    {icon ? glyph(icon, small ? 16 : 18, color) : null}
    {label ? <Text style={{ color, fontFamily: f, fontSize: small ? t.sm : t.md, fontWeight: theme.look.type.weight.strong, textAlign: "center" }}>{label}</Text> : null}
  </Pressable>
  );
};

/** A button in a screen's header (the web header has no side margins of its own). */
export const HeadBtn = ({ icon, label, a11y, onPress, ...rest }: Parameters<typeof Btn>[0]) => (
  <View style={{ marginHorizontal: Platform.OS === "web" ? s(2) : 0 }}>{icon && !label ? <IconBtn icon={icon} label={a11y || icon} onPress={onPress} size={theme.icon.lg} /> : <Btn kind="ghost" icon={icon} label={label} a11y={a11y} onPress={onPress} {...rest} />}</View> // a bare icon is a plain icon button, not an outlined circle
);

/** A bare icon you can press, with an optional count; `on` marks where you are. */
const IconBtn = ({ icon, label, onPress, badge = 0, on, size = 22 }: { icon: string; label: string; onPress: () => void; badge?: number; on?: boolean; size?: number }) => (
  <Pressable role="button" onPress={onPress} accessibilityLabel={label} hitSlop={s(1)} style={({ pressed }) => ({ padding: s(2), minWidth: theme.minTarget, minHeight: theme.minTarget, alignItems: "center", justifyContent: "center", borderRadius: r.sm, opacity: pressed ? 0.7 : 1, backgroundColor: on ? c.raised : "transparent" })}>
    {glyph(icon, size, c.text)}
    {badge > 0 && (
      <View style={{ position: "absolute", top: 0, right: 0, minWidth: s(4), minHeight: s(4), borderRadius: r.pill, backgroundColor: c.danger, alignItems: "center", justifyContent: "center", paddingHorizontal: s(1) }}>
        <Text style={{ color: c.white, fontFamily: f, fontSize: t.xs, fontWeight: "800" }}>{badge}</Text>
      </View>
    )}
  </Pressable>
);

export const Field = (p: TextInputProps) => (
  <TextInput
    placeholderTextColor={c.muted}
    {...p}
    style={[{ color: c.text, fontFamily: f, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border, borderRadius: r.md, paddingVertical: s(3), paddingHorizontal: s(4), fontSize: t.lg }, p.style]}
  />
);

export const H = ({ children }: { children: ReactNode }) => <Text style={{ color: c.text, fontFamily: f, fontSize: t.xl, fontWeight: theme.look.type.weight.title }}>{children}</Text>;
export const Muted = ({ children }: { children: ReactNode }) => <Text style={{ color: c.muted, fontFamily: f, fontSize: t.sm, lineHeight: lh(19) }}>{children}</Text>;

/** An app's icon on its colour, in a rounded square that scales with `size`: `icon` is a name of the icon set (drawn white, nudged to read on the colour) or an emoji a person chose. Children replace it; `dashed` draws an empty slot. */
export const Icon = ({ icon, color, size = 56, dashed, children }: { icon?: string; color?: string; size?: number; dashed?: boolean; children?: ReactNode }) => (
  <IconTile color={color} size={size} dashed={dashed}>
    {children ?? (looksLikeGlyph(icon) ? glyph(icon, size * 0.5, color ? readable(c.white, appColor(color), 3) : c.text) : icon ? <Text style={{ fontSize: size * 0.5 }}>{icon}</Text> : glyph("shape-outline", size * 0.5, c.muted))}
  </IconTile>
);

type Key = { nativeEvent: { key: string; shiftKey: boolean }; preventDefault(): void }; // a DOM KeyboardEvent on the web, RN's KeyEvent elsewhere
/** Long-press, and on a computer right-click or the menu key (Shift+F10) too: how anything opens its menu. Spread onto a Pressable. */
export const held = (f?: () => void) => (f ? {
  onLongPress: f,
  onContextMenu: (e: { preventDefault(): void }) => (e.preventDefault(), f()),
  onKeyDown: (e: Key) => void ((e.nativeEvent.key === "ContextMenu" || (e.nativeEvent.shiftKey && e.nativeEvent.key === "F10")) && (e.preventDefault(), f())),
} : {});

/** An app on a home grid: its icon (the children) with its name under it. `onLongPress` opens its menu (see `held`). */
const Tile = ({ label, width, onPress, onLongPress, dim, accessibilityLabel, children }: { label: string; width: number; onPress: () => void; onLongPress?: () => void; dim?: boolean; accessibilityLabel?: string; children: ReactNode }) => (
  <Pressable onPress={onPress} {...held(onLongPress)} accessibilityLabel={accessibilityLabel ?? label} style={{ width, alignItems: "center", gap: s(1), paddingVertical: s(2) }}>
    {children}
    {/* two lines, so a longer word in another language is never cut */}
    <Text numberOfLines={2} style={{ color: dim ? c.muted : c.text, fontFamily: f, fontSize: t.xs, lineHeight: lh(15), textAlign: "center", maxWidth: width - s(1) }}>{label}</Text>
  </Pressable>
);

/** A raised group of controls. */
export const Card = ({ children, style, variant = "card" }: { children: ReactNode; style?: StyleProp<ViewStyle>; variant?: "card" | "raised" }) => (
  <Panel variant={variant} radius={r.lg} style={[{ padding: s(4), gap: s(3) }, style]}>{children}</Panel>
);

/**
 * One line of a list: something on the left (an Icon), a title with an optional note under it (then the title is bold),
 * something on the right (a short text or a control); `onLongPress` opens its menu (see `held`). `line` draws a divider under it; `on` makes it a sidebar row
 * that lights up where you are. With `onPress` it's a button to screen readers; `checked` makes it one choice of several (a radio), `expanded` a header that opens what's under it.
 * With children instead, it just lines them up.
 */
export const Row = ({ left, title, sub, right, side, onPress, onLongPress, line, on, checked, expanded, accessibilityLabel, children }: { left?: ReactNode; title?: string; sub?: ReactNode; right?: ReactNode; side?: ReactNode; onPress?: () => void; onLongPress?: () => void; line?: boolean; on?: boolean; checked?: boolean; expanded?: boolean; accessibilityLabel?: string; children?: ReactNode }) => {
  if (children) return <View style={{ flexDirection: "row", alignItems: "center", gap: s(2) }}>{children}</View>;
  const nav = on !== undefined;
  const base: ViewStyle = { flexDirection: "row", alignItems: "center", gap: s(3), ...(line && { paddingVertical: s(2), borderBottomWidth: 1, borderBottomColor: c.border }), ...(nav && { padding: s(2), minHeight: theme.minTarget, borderRadius: r.sm }) };
  const lead = (
    <>
      {left}
      <View style={{ flex: 1 }}>
        <Text numberOfLines={sub !== undefined ? 2 : 1} style={{ color: c.text, fontFamily: f, fontSize: t.md, fontWeight: sub !== undefined ? "600" : "400" }}>{title}</Text>
        {typeof sub === "string" ? (sub ? <Muted>{sub}</Muted> : null) : sub}
      </View>
    </>
  );
  const tail = typeof right === "string" ? <Text style={{ color: c.muted, fontFamily: f, fontSize: t.sm, fontWeight: "600" }}>{right}</Text> : right;
  if (!onPress) return <View style={base}>{lead}{tail}</View>;
  const press = { onPress, ...held(onLongPress), accessibilityLabel, "aria-expanded": expanded, role: checked === undefined ? "button" : "radio", accessibilityState: checked === undefined ? (nav ? { selected: on } : undefined) : { checked } } as const;
  // `side` (a button, a switch) sits beside the pressable part, not inside it: a button in a button is invalid HTML and a screen reader can't reach the inner one.
  if (side) return <View style={base}><Pressable {...press} style={({ pressed }: { pressed: boolean }) => ({ flex: 1, flexDirection: "row", alignItems: "center", gap: s(3), opacity: pressed ? 0.7 : 1 })}>{lead}{tail}</Pressable>{side}</View>;
  return (
    <Pressable {...press} style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [base, nav && { backgroundColor: on ? c.raised : hovered ? c.surface : "transparent" }, !nav && pressed && { opacity: 0.7 }]}>
      {lead}{tail}
    </Pressable>
  );
};

/** A titled group: a heading over a Card (Settings), or `bare`: a small label over plain rows (home lists). */
export const Section = ({ title, bare, children }: { title?: string; bare?: boolean; children: ReactNode }) =>
  bare ? (
    <View>
      {title ? <Text style={{ color: c.muted, fontFamily: f, fontSize: t.sm, marginTop: s(4), marginBottom: s(1) }}>{title}</Text> : null}
      {children}
    </View>
  ) : (
    <View style={{ gap: s(3) }}>
      {title ? <H>{title}</H> : null}
      <Card>{children}</Card>
    </View>
  );

/** A layer over the dimmed screen; tapping outside or Back closes it. `panel` sets the content on a card. */
export const Sheet = ({ open, onClose, panel, children }: { open: boolean; onClose: () => void; panel?: boolean; children: ReactNode }) => open ? <SheetBody open={open} onClose={onClose} panel={panel}>{children}</SheetBody> : null; // unmounted at once: a fading-out Modal keeps its focus trap (and takes focus back) for ~250 ms, eating what's typed next
const SheetBody = ({ open, onClose, panel, children }: { open: boolean; onClose: () => void; panel?: boolean; children: ReactNode }) => (
  <Modal transparent visible={open} animationType={useReduceMotion() ? "none" : "fade"} onRequestClose={onClose}>
    <View style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: s(6) }}>
      <Pressable role="button" onPress={onClose} tabIndex={isTV() ? -1 : undefined} accessibilityLabel={w("Close")} style={[StyleSheet.absoluteFill, { backgroundColor: c.scrim }]} />{/* a remote closes with Back, and the scrim would swallow its focus */}
      {panel ? <Card variant="raised" style={{ width: "100%", maxWidth: 420 }}>{children}</Card> : children}
    </View>
  </Modal>
);

/** What a destructive action asks before it runs: the question, what happens, and the red button's label. */
type Ask = { title: string; note?: string; yes: string };
const Asking = ({ ask, onYes, onNo }: { ask: Ask; onYes: () => void; onNo: () => void }) => (
  <>
    <Text style={{ color: c.text, fontFamily: f, fontSize: t.lg, fontWeight: "700" }}>{ask.title}</Text>
    {ask.note ? <Muted>{ask.note}</Muted> : null}
    <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: s(2) }}>
      <Btn label={w("Cancel")} kind="ghost" onPress={onNo} />
      <Btn label={ask.yes} kind="danger" onPress={onYes} />
    </View>
  </>
);

/** A name to type before the action runs (New folder, Rename): `value` to start from, the button's label, and what gets the name. */
type Naming = { value?: string; yes: string; onName: (name: string) => void };
/** One row: a Material `icon` (or `left`, e.g. an app's Icon); `ask` confirms first and `name` asks for a name, both on the same sheet; `onLongPress` for a row that has its own menu; `group` heads a run of rows (a folder's tools by kind). */
export type MenuItem = { label: string; a11y?: string; onPress?: () => void; icon?: string; left?: ReactNode; danger?: boolean; ask?: Ask; name?: Naming; onLongPress?: () => void; group?: string };
const Name = ({ label, name, onDone, onNo }: { label: string; name: Naming; onDone: (n: string) => void; onNo: () => void }) => {
  const [v, setV] = useState(name.value ?? ""), ok = !!v.trim();
  return (
    <>
      <Text style={{ color: c.text, fontFamily: f, fontSize: t.lg, fontWeight: "700" }}>{label}</Text>
      <Field autoFocus value={v} onChangeText={setV} placeholder={w("Name")} accessibilityLabel={w("Name")} maxLength={40} returnKeyType="done" onSubmitEditing={() => ok && onDone(v.trim())} />
      <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: s(2) }}>
        <Btn label={w("Cancel")} kind="ghost" onPress={onNo} />
        <Btn label={name.yes} kind="primary" disabled={!ok} onPress={() => onDone(v.trim())} />
      </View>
    </>
  );
};
/** Actions on a sheet, under an optional `title`: one labelled row each with an icon. Destructive ones go last, in red; one with `ask` confirms first, on the same sheet. */
export function Menu({ open, onClose, items, title }: { open: boolean; onClose: () => void; items: MenuItem[]; title?: string }) {
  const [step, setStep] = useState<MenuItem | null>(null), close = () => (setStep(null), onClose()), tall = useWindowDimensions().height * 0.7;
  useEffect(() => void (open || setStep(null)), [open]);
  const rows = [...items.filter((m) => !m.danger), ...items.filter((m) => m.danger)];
  return (
    <Sheet open={open} onClose={close} panel>
      {step?.ask ? <Asking ask={step.ask} onNo={close} onYes={() => (close(), step.onPress?.())} />
      : step?.name ? <Name label={step.label} name={step.name} onNo={close} onDone={(n) => (close(), step.name?.onName(n))} />
      : (
        <>
          {title ? <Text numberOfLines={1} style={{ color: c.text, fontFamily: f, fontSize: t.md, fontWeight: "700" }}>{title}</Text> : null}
          <ScrollView style={{ maxHeight: tall }} contentContainerStyle={{ gap: s(1) }}>
            {rows.map((m, i) => [
              m.group && m.group !== rows[i - 1]?.group ? <Text key={`g${i}`} style={{ color: c.muted, fontFamily: f, fontSize: t.sm, marginTop: i ? s(2) : 0 }}>{m.group}</Text> : null,
              <Pressable key={`${i}${m.label}`} role="button" accessibilityLabel={m.a11y ?? m.label} onPress={() => (m.ask || m.name ? setStep(m) : (close(), m.onPress?.()))} {...held(m.onLongPress)}
                style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: s(3), minHeight: 44, opacity: pressed ? 0.7 : 1, ...(m.danger && i > 0 && !rows[i - 1].danger && { borderTopWidth: 1, borderTopColor: c.border, marginTop: s(2), paddingTop: s(2) }) })}>
                {m.left ?? (m.icon ? <View style={{ width: 28, alignItems: "center" }}>{glyph(m.icon, 20, m.danger ? c.danger : c.muted)}</View> : null) /* as wide as an app's icon, so every label lines up */}
                <Text numberOfLines={1} style={{ flexShrink: 1, color: m.danger ? c.danger : c.text, fontFamily: f, fontSize: t.lg }}>{m.label}</Text>
              </Pressable>,
            ])}
          </ScrollView>
        </>
      )}
    </Sheet>
  );
}

/** The same question outside a menu: `ask({ title, note, yes, onYes })` opens it. */
function useAsk(): [ReactNode, (a: Ask & { onYes: () => void }) => void] {
  const [a, setA] = useState<(Ask & { onYes: () => void }) | null>(null);
  return [<Sheet key="ask" open={!!a} onClose={() => setA(null)} panel>{a ? <Asking ask={a} onNo={() => setA(null)} onYes={() => (setA(null), a.onYes())} /> : null}</Sheet>, setA];
}

/** Nothing to show (yet): an optional icon and title, a note, and maybe a way forward. */
export const Empty = ({ icon, title, note, children }: { icon?: string; title?: string; note?: string; children?: ReactNode }) => (
  <View style={{ alignItems: "center", gap: s(3), paddingVertical: s(8), paddingHorizontal: s(4), alignSelf: "center", maxWidth: 420 }}>
    {icon ? <View style={{ width: 72, height: 72, borderRadius: r.pill, backgroundColor: c.raised, alignItems: "center", justifyContent: "center" }}>{glyph(icon, 36, c.muted)}</View> : null}
    {title ? <H>{title}</H> : null}
    {note ? <Text style={{ color: c.muted, fontFamily: f, fontSize: t.md, lineHeight: lh(21), textAlign: "center" }}>{note}</Text> : null}
    {children}
  </View>
);

/** A problem that needs you, shown in place until it's dealt with (a toast is for "done"). */
export const Banner = ({ children, icon = "error-outline" }: { children: ReactNode; icon?: string }) => (
  <View role="alert" style={{ flexDirection: "row", alignItems: "center", gap: s(3), padding: s(3), borderRadius: r.md, borderWidth: 1, borderColor: c.danger, backgroundColor: c.surface }}>
    {glyph(icon, 20, c.danger)}
    <Text style={{ flex: 1, color: c.text, fontFamily: f, fontSize: t.sm, lineHeight: lh(19) }}>{children}</Text>
  </View>
);

type Said = { msg: string; undo?: () => void };
let said: Said | null = null;
const hosts = new Set<(x: Said | null) => void>();
/** How long Undo stays offered: what it needs is held by the toast (src/shell/undo.ts) and goes with it. */
export const UNDO_MS = 8000;
/** Says something is done, from any screen: one note at a time at the bottom, gone after a moment. `undo` adds an Undo button and keeps it up for UNDO_MS. */
export const toast = (msg: string, undo?: () => void) => ((said = msg ? { msg, undo } : null), hosts.forEach((f) => f(said)));

/** Where toasts show: once, over every screen, in the root layout. */
export function Toasts() {
  const [now, setNow] = useState(said);
  useEffect(() => (hosts.add(setNow), () => void hosts.delete(setNow)), []);
  useEffect(() => {
    if (!now) return;
    const t = setTimeout(() => said === now && toast(""), now.undo ? UNDO_MS : 2600);
    return () => clearTimeout(t);
  }, [now]);
  if (!now) return null;
  return (
    <View pointerEvents="box-none" style={{ position: "absolute", bottom: s(24), left: s(4), right: s(4), alignItems: "center" }}>
      <View role="alert" pointerEvents={now.undo ? "auto" : "none"} style={{ flexDirection: "row", alignItems: "center", gap: s(4), maxWidth: 520, backgroundColor: c.text, borderRadius: r.pill, paddingVertical: s(3), paddingLeft: s(5), paddingRight: s(now.undo ? 3 : 5) }}>
        <Text style={{ flexShrink: 1, color: c.bg, fontFamily: f, fontSize: t.md, fontWeight: "600" }}>{now.msg}</Text>
        {now.undo ? (
          <Pressable role="button" accessibilityLabel={w("Undo")} hitSlop={s(2)} onPress={() => (toast(""), now.undo?.())} style={({ pressed }) => ({ paddingHorizontal: s(2), opacity: pressed ? 0.7 : 1 })}>
            <Text style={{ color: palettes[theme.mode === "dark" ? "light" : "dark"].accent, fontFamily: f, fontSize: t.md, fontWeight: "800" }}>{w("Undo")}</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

/** For screens that place their own: the node is empty now, and `say` is `toast`. */
export const useToast = (): [ReactNode, (m: string) => void] => [null, toast];

export const page = { padding: s(5), gap: s(4), maxWidth: 760, width: "100%", alignSelf: "center" } as const;
/** An app's page: the same, but a desktop's width is used (up to 1200) instead of a phone-sized column. */
export const wide = { ...page, maxWidth: 1200 } as const;

/** Shows any text as QR: one code, or a loop of codes the Utopia scanner stitches back together. */
const QRSheet = ({ text, title, onClose }: { text: string; title: string; onClose: () => void }) => {
  const frames = useMemo(() => (text ? qrFrames(text) : []), [text]), [i, setI] = useState(0);
  useEffect(() => {
    setI(0);
    if (frames.length < 2) return;
    const t = setInterval(() => setI((x) => (x + 1) % frames.length), 300);
    return () => clearInterval(t);
  }, [frames]);
  return (
    <Sheet open={!!text} onClose={onClose}>
      <Pressable onPress={onClose} style={{ alignItems: "center", gap: s(4) }}>
        <Text style={{ color: c.white, fontFamily: f, fontSize: t.lg, fontWeight: "700" }}>{title}</Text>
        <View style={{ backgroundColor: c.white, padding: s(4), borderRadius: r.lg }}>{frames[i] ? <QRCode value={frames[i]} size={270} ecl="L" /> : null}</View>
        <Text style={{ color: c.white, opacity: 0.8, fontFamily: f, fontSize: t.md, textAlign: "center" }}>{frames.length > 1 ? w("{length} codes in a loop: scan with Utopia (Discover › Scan) and hold steady.", { length: frames.length }) : w("Scan with Utopia or any camera.")} {w("Tap to close.")}</Text>
      </Pressable>
    </Sheet>
  );
};
