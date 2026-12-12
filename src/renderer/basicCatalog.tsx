import { useReduceMotion } from "./motion";
import { createContext, createElement, useContext, useEffect, useRef, useState } from "react";
import {
  Modal as RNModal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch as RNSwitch,
  Text as RNText,
  TextInput,
  View,
  type HostInstance,
  type ImageStyle,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { BASIC_CATALOG_ID, type BasicComponentType } from "../a2ui";
import type { ComponentRenderer, NodeApi, RendererCatalog } from "./Surface";
import RNSlider from "@react-native-community/slider";
import { Image as XImage, type ImageContentFit } from "expo-image";
import { glyph, KIT, md, useLoadable } from "./kit";
import { theme } from "./theme";
import { lh, track } from "../shell/strings";

import { w as tw } from "../shell/strings/localize";
import { locale } from "../shell/strings";
const c = theme.color;

const JUSTIFY: Record<string, ViewStyle["justifyContent"]> = {
  start: "flex-start", center: "center", end: "flex-end", spaceBetween: "space-between",
  spaceAround: "space-around", spaceEvenly: "space-evenly", stretch: "flex-start",
};
const ALIGN: Record<string, ViewStyle["alignItems"]> = { start: "flex-start", center: "center", end: "flex-end", stretch: "stretch" };
const IMAGE_SIZE: Record<string, ImageStyle> = {
  icon: { width: 24, height: 24 },
  avatar: { width: 48, height: 48, borderRadius: 24 },
  smallFeature: { width: 96, height: 96 },
  mediumFeature: { width: "100%", height: 160 },
  largeFeature: { width: "100%", height: 240 },
  header: { width: "100%", height: 200 },
};
/** A2UI icon names (camelCase Material names) → Material Icons glyphs. */
const MI: Record<string, string> = { favoriteOff: "favorite-border", starOff: "star-border" };

/** Lets a Button used as a Modal trigger open its Modal in addition to running its own action. */
const ModalTrigger = createContext<(() => void) | null>(null);

function Errors({ node, show = true }: { node: NodeApi; show?: boolean }) {
  const failures = node.failures();
  if (!show || !failures.length) return null;
  return (
    <>
      {failures.map((f, i) => (
        <RNText key={i} style={s.error}>{f.message ?? "Invalid value"}</RNText>
      ))}
    </>
  );
}

function Label({ text }: { text: string }) {
  return text ? <RNText style={lab()}>{text}</RNText> : null;
}

/** Plain text, or markdown (headings, **bold**, lists, links, bare URLs) when it looks like markdown. Inside Utopia's own apps
 * (PlainText) markdown is opt-in, `markdown: true`: they show other apps' names and imported cells, which must never become links. */
const MDISH = /[*_#`[]|https?:\/\/|^\s*([-+]|\d+\.)\s/m;
export const PlainText = createContext(false);
const text = ({ def, node }: Parameters<ComponentRenderer>[0], plain: boolean) => {
  const tone = ({ bad: c.danger, good: c.good, warn: c.warn, muted: c.muted, accent: c.accent, onFill: c.black } as Record<string, string>)[node.string(def.color)]; // a tone, never a raw colour
  const t = node.string(def.text), base = { ...(def.variant === "caption" ? s.caption : body()), ...(def.align === "center" && { textAlign: "center" as const }), ...(tone && { color: tone }) };
  const markdown = def.markdown === true || (!plain && def.markdown !== false && MDISH.test(t));
  return <View style={node.style} {...node.a11y}>{markdown ? md(t, base) : <RNText numberOfLines={typeof def.maxLines === "number" ? def.maxLines : undefined} style={base}>{t}</RNText>}</View>;
};

const Image: ComponentRenderer = ({ def, node }) => {
  const url = node.string(def.url), ok = useLoadable(); // remote images load only from the app's hosts
  return !url || !ok(url) ? null : (
  <XImage
    source={{ uri: url }}
    contentFit={def.fit === "scaleDown" ? "scale-down" : ((def.fit as ImageContentFit) ?? "cover")}
    accessibilityLabel={node.string(def.description)}
    style={[s.image, IMAGE_SIZE[String(def.variant)] ?? IMAGE_SIZE.mediumFeature, node.style]}
    {...node.a11y}
  />
  );
};

const Icon: ComponentRenderer = ({ def, node }) => {
  const name = node.string(def.name);
  return <View style={node.style} aria-label={name} {...node.a11y}>{glyph(MI[name] ?? name.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`), 22)}</View>;
};

/** Video and audio go through the kit's Media: expo-video or YouTube, tap-to-load for undeclared hosts. */
const Media = (height: number): ComponentRenderer => (p) => <KIT.Media {...p} def={{ height, ...p.def }} />;

const flex = (direction: "row" | "column"): ComponentRenderer =>
  function Flex({ def, node }) {
    const linky = useContext(LinkButton), kids = node.children(def.children);
    if (!kids.length && typeof def.children === "object" && !Array.isArray(def.children)) return null; // an empty list's placeholder takes no gap
    const box = (
      <View
        style={[
          direction === "row" ? s.row : s.column,
          { justifyContent: JUSTIFY[String(def.justify)] ?? "flex-start", alignItems: ALIGN[String(def.align)] ?? (direction === "row" ? "center" : "stretch") },
          node.style,
        ]}
        {...node.a11y}
      >
        {kids}
      </View>
    );
    const stack = <InColumn.Provider value={direction === "column"}>{box}</InColumn.Provider>;
    return linky ? <ButtonTextColor.Provider value={null}><LinkButton.Provider value={false}>{stack}</LinkButton.Provider></ButtonTextColor.Provider> : stack; // a text button holding a layout (a choice row): its texts keep their own colours
  };

/** The app screen's scroller (AppPage): where it's scrolled to and how tall it is, the view its content sits in, and news of either changing (`true`: a layout). */
export type Page = { at(): { y: number; h: number }; content(): HostInstance | null; on(f: (layout: boolean) => void): () => void };
/** Set inside AppPage: a long List there renders only the rows near the screen. */
export const VirtualPage = createContext<Page | null>(null);
const LONG = 60, STEP = 20; // up to LONG rows render all at once, as everywhere else; past it, rows come and go STEP at a time
const List: ComponentRenderer = ({ def, node }) => {
  const horizontal = def.direction === "horizontal", page = useContext(VirtualPage), rows = page && !horizontal ? node.rows(def.children) : null;
  const align = { alignItems: ALIGN[String(def.align)] ?? (horizontal ? "center" : "stretch") };
  if (page && rows && rows.length > LONG) return <Rows page={page} rows={rows} style={[s.column, align, node.style]} a11y={node.a11y} />;
  return (
    <ScrollView horizontal={horizontal} style={node.style} contentContainerStyle={[horizontal ? s.row : s.column, align]} {...node.a11y}>
      {node.children(def.children)}
    </ScrollView>
  );
};

/**
 * A long List on the app screen: the rows within a screen of what's shown, between spacers as tall as the rows they stand for
 * (as measured once seen, the average until then). Placed against the page's content view, not its scroller, so scrolling
 * doesn't skew the measure on any platform.
 */
function Rows({ page, rows, style, a11y }: { page: Page; rows: NonNullable<ReturnType<NodeApi["rows"]>>; style: StyleProp<ViewStyle>; a11y: Record<string, unknown> }) {
  const box = useRef<HostInstance>(null), [size] = useState<number[]>(() => []), [win, setWin] = useState([0, 30]), n = rows.length;
  useEffect(() => {
    let top = 0; // where the list sits in the page's content
    const fit = () => {
      const { y, h } = page.at(), o = starts(size, n), row = (v: number) => { const i = o.findIndex((x) => x > v); return i < 0 ? n : i; }; // the first row starting past v
      if (!h) return; // not laid out yet: the first rows stay
      const a = Math.floor(Math.max(0, row(y - top - h) - 1) / STEP) * STEP, b = Math.min(n, Math.ceil(row(y - top + 2 * h) / STEP) * STEP);
      setWin((w) => (w[0] === a && w[1] === b ? w : [a, b]));
    };
    const measure = (at = page.content()) => at && box.current?.measureLayout(at, (_x, y) => ((top = y), fit()), () => undefined);
    measure();
    return page.on((layout) => (layout ? measure() : fit()));
  }, [page, size, n]);
  // a focused row keeps STEP rows either side, so Tab and Shift+Tab reach the next row before the scroll catches up
  const near = (i: number) => setWin((w) => { const a = Math.max(0, Math.min(w[0], Math.floor((i - STEP) / STEP) * STEP)), b = Math.min(n, Math.max(w[1], Math.ceil((i + STEP + 1) / STEP) * STEP)); return w[0] === a && w[1] === b ? w : [a, b]; });
  const o = starts(size, n), a = Math.min(win[0], n), b = Math.min(win[1], n);
  return (
    <View ref={box} style={style} {...a11y}>
      {a > 0 && <View style={{ height: o[a] - GAP }} />}
      {Array.from({ length: b - a }, (_, k) => a + k).map((i) => <View key={i} onFocus={() => near(i)} onLayout={(e) => void (size[i] = e.nativeEvent.layout.height)}>{rows.row(i)}</View>)}
      {b < n && <View style={{ height: o[n] - o[b] - GAP }} />}
    </View>
  );
}
const GAP = theme.space(3); // s.column's, between rows
/** Where each of `n` rows starts in a list, and where the last ends: as measured, the average for rows not seen yet. */
const starts = (size: number[], n: number) => {
  const seen = size.filter((x) => x > 0), avg = seen.length ? seen.reduce((a, b) => a + b, 0) / seen.length : 64, o = [0];
  for (let i = 0; i < n; i++) o.push(o[i] + (size[i] || avg) + GAP);
  return o;
};

const Card: ComponentRenderer = ({ def, node }) => <View style={[s.card, node.style]} {...node.a11y}>{node.child(def.child)}</View>;

const Divider: ComponentRenderer = ({ def, node }) => (
  <View style={[def.axis === "vertical" ? s.dividerV : s.dividerH, node.style]} {...node.a11y} />
);

const Tabs: ComponentRenderer = ({ def, node }) => {
  const [active, setActive] = useState(0);
  const tabs = Array.isArray(def.tabs) ? (def.tabs as { title?: unknown; child?: unknown }[]) : [];
  const current = tabs[Math.min(active, tabs.length - 1)];
  return (
    <View style={[s.column, node.style]} {...node.a11y}>
      <View style={s.tabBar} role="tablist">
        {tabs.map((t, i) => (
          <Pressable key={i} role="tab" aria-selected={i === active} onPress={() => setActive(i)} style={[s.tab, i === active && s.tabActive]}>
            <RNText style={[body(), i === active && s.bold]}>{node.string(t.title)}</RNText>
          </Pressable>
        ))}
      </View>
      {current ? node.child(current.child) : null}
    </View>
  );
};

const Modal: ComponentRenderer = ({ def, node }) => {
  const [open, setOpen] = useState(false), still = useReduceMotion();
  return (
    <View style={node.style} {...node.a11y}>
      <ModalTrigger.Provider value={() => setOpen(true)}>
        <Pressable onPress={() => setOpen(true)}>{node.child(def.trigger)}</Pressable>
      </ModalTrigger.Provider>
      <RNModal visible={open} transparent animationType={still ? "none" : "fade"} onRequestClose={() => setOpen(false)}>
        <View style={s.backdrop}>
          <View style={[s.card, s.modal]}>
            {/* over the page, not scrolled by it: its lists render every row */}
            <VirtualPage.Provider value={null}>{node.child(def.content)}</VirtualPage.Provider>
            <Pressable style={[s.button, s.buttonBorderless]} onPress={() => setOpen(false)} role="button">
              <RNText style={s.buttonTextBorderless}>{tw("Close")}</RNText>
            </Pressable>
          </View>
        </View>
      </RNModal>
    </View>
  );
};

const Button: ComponentRenderer = ({ def, node }) => {
  const openModal = useContext(ModalTrigger);
  const disabled = node.failures().length > 0;
  const listed = useContext(InColumn) && node.string(def.variant) === "borderless";
  const variant = node.string(def.variant) || "default"; // may be bound, e.g. primary when chosen
  return (
    <Pressable
      role="button"
      aria-disabled={disabled}
      disabled={disabled}
      onPress={() => {
        node.dispatch(def.action);
        openModal?.();
      }}
      style={({ pressed }) => [
        s.button,
        variant === "primary" ? s.buttonPrimary : variant === "borderless" ? s.buttonBorderless : variant === "danger" ? s.buttonDanger : s.buttonDefault,
        listed && { alignItems: "flex-start", paddingHorizontal: 0 },
        pressed && { opacity: 0.8 },
        disabled && { opacity: 0.4 },
        node.style,
      ]}
      {...node.a11y}
    >
      <ButtonTextColor.Provider value={variant === "primary" ? c.accentText : variant === "borderless" ? c.accent : variant === "danger" ? c.danger : c.text}>
        <LinkButton.Provider value={variant === "borderless"}>{node.child(def.child)}</LinkButton.Provider>
      </ButtonTextColor.Provider>
    </Pressable>
  );
};
const ButtonTextColor = createContext<string | null>(null);
const LinkButton = createContext(false);
/** Whether the nearest Row/Column is a column: a text button there is a list item or link, on the left edge; in a row it is one of a set. */
const InColumn = createContext(false);

// Beyond the A2UI enum (shortText|longText|number|obscured): keyboard and autofill hints. A code asks for the one-time-code autofill: iOS and web call it one-time-code, Android sms-otp. Unknown variants render as plain text (lint warns).
const hints = (x: Record<string, unknown>) => ({ autoCapitalize: "none", autoCorrect: false, ...x });
export const FIELD_PROPS: Record<string, Record<string, unknown>> = {
  email: hints({ keyboardType: "email-address", inputMode: "email", autoComplete: "email", textContentType: "emailAddress" }),
  phone: hints({ keyboardType: "phone-pad", inputMode: "tel", autoComplete: "tel", textContentType: "telephoneNumber" }),
  url: hints({ keyboardType: "url", inputMode: "url", autoComplete: "off", textContentType: "URL" }),
  code: hints({ keyboardType: "number-pad", inputMode: "numeric", autoComplete: Platform.OS === "android" ? "sms-otp" : "one-time-code", textContentType: "oneTimeCode" }),
  pin: hints({ keyboardType: "number-pad", inputMode: "numeric", secureTextEntry: true, maxLength: 12, autoComplete: "off" }), // digits only (below), hidden
};
const TextField: ComponentRenderer = ({ def, node }) => {
  const variant = String(def.variant ?? "shortText");
  const value = node.string(def.value);
  const [touched, setTouched] = useState(false); // don't scold before the user has typed
  return (
    <View style={[s.field, node.style]}>
      <Label text={node.string(def.label)} />
      <View style={[s.row, { alignItems: "stretch" }]}>
      <TextInput
        value={value}
        onChangeText={(t) => (setTouched(true), node.write(def.value, variant === "pin" ? t.replace(/\D/g, "") : t), def.action && node.dispatch(def.action))} // action: after each change
        onBlur={() => setTouched(true)}
        placeholder={node.string(def.placeholder)}
        placeholderTextColor={c.muted}
        multiline={variant === "longText"}
        secureTextEntry={variant === "obscured"}
        selectTextOnFocus={def.selectOnFocus === true} // a tap selects all, so typing replaces it
        keyboardType={variant === "number" ? "decimal-pad" : "default"}
        {...(Object.hasOwn(FIELD_PROPS, variant) ? FIELD_PROPS[variant] : {})}
        aria-label={node.string(def.label)}
        style={[s.input, { flex: 1 }, variant === "longText" && { minHeight: 96, textAlignVertical: "top" }]}
        {...node.a11y}
      />
      {variant === "number" ? (
        <>
          {(["−", "+"] as const).map((sign) => (
            <Pressable key={sign} role="button" aria-label={`${sign === "+" ? "Increase" : "Decrease"} ${node.string(def.label)}`} onPress={() => (setTouched(true), node.write(def.value, String(Math.round(((Number(value) || 0) + (sign === "+" ? 1 : -1)) * 1000) / 1000)))} style={s.step}>
              <RNText style={[body(), { fontSize: 22 }]}>{sign}</RNText>
            </Pressable>
          ))}
        </>
      ) : null}
      </View>
      <Errors node={node} show={touched || value !== ""} />
    </View>
  );
};

/** With an `action` the box runs it instead of writing `value` (a read-only value, like a system app's); `variant: "switch"` draws a switch. */
const CheckBox: ComponentRenderer = ({ def, node }) => {
  const checked = node.bool(def.value), flip = () => (def.action ? node.dispatch(def.action) : node.write(def.value, !checked));
  if (def.variant === "switch")
    return (
      <View style={[s.row, node.style]}>
        {def.label ? <RNText style={[body(), { flex: 1 }]}>{node.string(def.label)}</RNText> : null}
        <RNSwitch value={checked} disabled={node.failures().length > 0} onValueChange={flip} trackColor={{ true: c.accent, false: c.border }} thumbColor={c.white} {...node.a11y} />
        <Errors node={node} />
      </View>
    );
  return (
    <View style={node.style}>
      <Pressable role="checkbox" aria-checked={checked} onPress={flip} style={s.row} {...node.a11y}>
        <View style={[s.box, checked && s.boxOn]}>{checked ? <RNText style={s.check}>✓</RNText> : null}</View>
        <RNText style={body()}>{node.string(def.label)}</RNText>
      </Pressable>
      <Errors node={node} />
    </View>
  );
};

const ChoicePicker: ComponentRenderer = ({ def, node }) => {
  const [filter, setFilter] = useState("");
  const multiple = def.variant === "multipleSelection";
  const raw = node.resolve(def.value);
  const selected = Array.isArray(raw) ? raw.map(String) : typeof raw === "string" ? [raw] : [];
  const bound = node.resolve(def.options); // options may also come from data: {"@path": "/somewhere"} → [{label, value}]
  const options = (Array.isArray(def.options) ? def.options : Array.isArray(bound) ? bound : []) as { label?: unknown; value?: unknown }[];
  const visible = options.filter((o) => !filter || node.string(o.label).toLowerCase().includes(filter.toLowerCase()));
  const toggle = (v: string) =>
    node.write(def.value, multiple ? (selected.includes(v) ? selected.filter((x) => x !== v) : [...selected, v]) : [v]);
  const strip = useRef<{ scrollTo: (o: { x: number; animated: boolean }) => void }>(null), atFirst = selected[0] === String(options[0]?.value ?? "");
  useEffect(() => void (atFirst && strip.current?.scrollTo({ x: 0, animated: false })), [atFirst]); // back to the first: in view again
  const chips = visible.map((o) => {
    const v = String(o.value);
    const on = selected.includes(v);
    return (
      <Pressable key={v} role={multiple ? "checkbox" : "radio"} aria-checked={on} onPress={() => toggle(v)} style={[s.chip, on && s.chipOn]}>
        <RNText style={[body(), on && { color: c.accentText }]}>{node.string(o.label)}</RNText>
      </Pressable>
    );
  });
  return (
    <View style={[s.field, node.style]} role={multiple ? "group" : "radiogroup"} {...node.a11y}>
      <Label text={node.string(def.label)} />
      {def.filterable === true ? (
        <TextInput value={filter} onChangeText={setFilter} placeholder={tw("Filter…")} placeholderTextColor={c.muted} style={s.input} />
      ) : null}
      {def.direction === "horizontal" ? (
        <ScrollView ref={strip as never} horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.row}>{chips}</ScrollView>
      ) : (
        <View style={[s.row, s.wrap]}>{chips}</View>
      )}
      <Errors node={node} />
    </View>
  );
};

const Slider: ComponentRenderer = ({ def, node }) => {
  const min = typeof def.min === "number" ? def.min : 0;
  const max = typeof def.max === "number" ? def.max : 100;
  const value = Math.min(max, Math.max(min, node.number(def.value) ?? min));
  const steps = typeof def.steps === "number" && def.steps > 0 ? def.steps : 0;
  const label = node.string(def.label);
  if (steps === max - min && steps > 0 && steps <= 10 && Number.isInteger(min)) {
    const stars = /rat|star|score|quality|enjoy|mood/i.test(label) && min <= 1 && max <= 5;
    const picks = Array.from({ length: steps + 1 }, (_, i) => min + i).filter((n) => !stars || n > 0);
    return (
      <View style={[s.field, node.style]} role="radiogroup" {...node.a11y}>
        <Label text={label} />
        <View style={[s.row, s.wrap]}>
          {picks.map((n) => {
            const on = stars ? n <= value : n === value;
            return (
              <Pressable key={n} role="radio" aria-checked={n === value} aria-label={`${label} ${n}`} onPress={() => node.write(def.value, n)} style={stars ? { padding: 4 } : [s.chip, { minWidth: 44, alignItems: "center" }, on && s.chipOn]}>
                <RNText style={stars ? { fontSize: 32, color: on ? c.warn : c.border } : [body(), on && { color: c.accentText }]}>{stars ? "★" : n}</RNText>
              </Pressable>
            );
          })}
        </View>
        <Errors node={node} />
      </View>
    );
  }
  return (
    <View style={[s.field, node.style]}>
      <View style={[s.row, { justifyContent: "space-between" }]}>
        <Label text={node.string(def.label)} />
        <RNText style={s.caption}>{value}</RNText>
      </View>
      <RNSlider minimumValue={min} maximumValue={max} step={steps ? (max - min) / steps : 0} value={value} accessibilityLabel={label} {...node.a11y}
        onValueChange={(v: number) => node.write(def.value, Math.round(v * 1000) / 1000)} minimumTrackTintColor={c.accent} maximumTrackTintColor={c.border} thumbTintColor={c.text} />
      <Errors node={node} />
    </View>
  );
};

// Native date picker is loaded only on phones (web uses the browser's own input).
const Picker = Platform.OS === "web" ? null : (require("@react-native-community/datetimepicker").default as React.ComponentType<Record<string, unknown>>);
const ymd = (d: Date) => d.toLocaleDateString("en-CA");
const hm = (d: Date) => d.toTimeString().slice(0, 5);
const DateTimeInput: ComponentRenderer = ({ def, node }) => {
  const date = def.enableDate !== false, time = def.enableTime === true;
  const type = date && time ? "datetime-local" : time ? "time" : "date";
  const v = node.string(def.value);
  const [open, setOpen] = useState(false);
  const [half, setHalf] = useState<Date | null>(null); // Android date-and-time: the picked date, waiting for its time
  const d = !v ? null : new Date(time && !date ? `2000-01-01T${v}` : date && !time ? `${v}T12:00` : v);
  const ok = d && !isNaN(+d);
  const put = (x: Date) => node.write(def.value, type === "date" ? ymd(x) : type === "time" ? hm(x) : `${ymd(x)}T${hm(x)}`);
  const pretty = !ok ? tw("Pick…") : [date && d.toLocaleDateString(locale(), { weekday: "short", month: "short", day: "numeric", ...(d.getFullYear() !== new Date().getFullYear() && { year: "numeric" }) }), time && d.toLocaleTimeString(locale(), { hour: "numeric", minute: "2-digit" })].filter(Boolean).join(" · ");
  const label = node.string(def.label);
  const quick: [string, number][] = date ? [[tw("Today"), 0], [tw("Tomorrow"), 1], [tw("Next week"), 7]] : [];
  return (
    <View style={[s.field, node.style]}>
      <Label text={label} />
      {Platform.OS === "web" ? (
        createElement("input", { type, value: v, "aria-label": label || type, onChange: (e: { target: { value: string } }) => node.write(def.value, e.target.value), style: { color: c.text, background: c.raised, border: `1px solid ${c.border}`, borderRadius: theme.radius - 4, padding: "10px 12px", fontSize: theme.font.body, colorScheme: theme.mode, fontFamily: "inherit" } })
      ) : (
        <Pressable role="button" aria-label={label} onPress={() => setOpen(!open)} style={s.input} {...node.a11y}>
          <RNText style={[body(), !ok && { color: c.muted }]}>{pretty}</RNText>
        </Pressable>
      )}
      {open && Picker ? (
        <Picker key={half ? "time" : "date"} value={half ?? (ok ? d : new Date())} mode={type === "datetime-local" ? (Platform.OS === "ios" ? "datetime" : half ? "time" : "date") : type} display={Platform.OS === "ios" ? (type === "time" ? "spinner" : "inline") : "default"} themeVariant={theme.mode}
          onChange={(e: { type: string }, x?: Date) => {
            const next = e.type === "set" && x;
            if (Platform.OS === "android" && type === "datetime-local" && !half && next) return setHalf(next); // date first, then the time picker; nothing is written until both are set
            setOpen(Platform.OS === "ios" && !half);
            setHalf(null);
            if (next) put(next);
          }} />
      ) : null}
      {quick.length ? (
        <View style={[s.row, s.wrap]}>
          {quick.map(([name, days]) => {
            const t = new Date(Date.now() + days * 864e5);
            const on = v.startsWith(ymd(t));
            return (
              <Pressable key={name} role="button" onPress={() => (put(ok && time ? new Date(`${ymd(t)}T${hm(d)}`) : t), setOpen(false))} style={[s.chip, on && s.chipOn]}>
                <RNText style={[s.caption, { color: on ? c.accentText : c.text }]}>{name}</RNText>
              </Pressable>
            );
          })}
        </View>
      ) : null}
      <Errors node={node} />
    </View>
  );
};

/** Text inside a Button inherits the button's text color; a caption stays a caption (a card's description). */
const ButtonAwareText: ComponentRenderer = (props) => {
  const color = useContext(ButtonTextColor), plain = useContext(PlainText), lines = typeof props.def.maxLines === "number" ? props.def.maxLines : undefined;
  if (!color || props.def.variant === "caption") return text(props, plain);
  return <RNText numberOfLines={lines} style={[body(), s.bold, { color }, props.node.style]}>{props.node.string(props.def.text)}</RNText>;
};

export const basicRendererCatalog: RendererCatalog = {
  id: BASIC_CATALOG_ID,
  components: {
    Text: ButtonAwareText,
    Image,
    Icon,
    Video: Media(220),
    AudioPlayer: Media(64),
    Row: flex("row"),
    Column: flex("column"),
    List,
    Card,
    Tabs,
    Modal,
    Divider,
    Button,
    TextField,
    CheckBox,
    ChoicePicker,
    Slider,
    DateTimeInput,
  } satisfies Record<BasicComponentType, ComponentRenderer>,
};

/** Text styles read at each draw: Indian scripts need more line height and no letter-spacing (theme.ts lh, track), and a language switch has no reload. */
const body = () => ({ color: c.text, fontSize: theme.font.body, lineHeight: lh(22) });
const lab = () => ({ color: c.muted, fontSize: theme.font.caption, fontWeight: "600" as const, textTransform: "uppercase" as const, letterSpacing: track(0.6) });
const s = StyleSheet.create({
  caption: { color: c.muted, fontSize: theme.font.caption },
  bold: { fontWeight: "700" },
  error: { color: c.danger, fontSize: theme.font.caption },
  icon: { color: c.text, fontSize: 20 },
  row: { flexDirection: "row", gap: theme.space(2) },
  column: { flexDirection: "column", gap: theme.space(3) },
  wrap: { flexWrap: "wrap" },
  image: { borderRadius: theme.radius, backgroundColor: c.raised },
  card: { backgroundColor: c.surface, borderColor: c.border, borderWidth: 1, borderRadius: theme.radius, padding: theme.space(4) },
  dividerH: { height: StyleSheet.hairlineWidth, backgroundColor: c.border, alignSelf: "stretch" },
  dividerV: { width: StyleSheet.hairlineWidth, backgroundColor: c.border, alignSelf: "stretch" },
  tabBar: { flexDirection: "row", gap: theme.space(1), borderBottomColor: c.border, borderBottomWidth: 1 },
  tab: { paddingVertical: theme.space(2), paddingHorizontal: theme.space(3) },
  tabActive: { borderBottomColor: c.accent, borderBottomWidth: 2 },
  backdrop: { flex: 1, backgroundColor: c.scrim, alignItems: "center", justifyContent: "center", padding: theme.space(6) },
  modal: { minWidth: 280, maxWidth: 560, gap: theme.space(3) },
  button: { borderRadius: theme.radius, paddingVertical: theme.space(2.5), paddingHorizontal: theme.space(4), minHeight: 44, alignItems: "center", justifyContent: "center" },
  buttonDefault: { backgroundColor: c.raised, borderColor: c.border, borderWidth: 1 },
  buttonPrimary: { backgroundColor: c.accent },
  buttonBorderless: { backgroundColor: "transparent" },
  buttonDanger: { backgroundColor: c.raised, borderColor: c.danger, borderWidth: 1 },
  buttonTextBorderless: { color: c.accent, fontWeight: "700" },
  field: { gap: theme.space(1.5) },
  step: { minWidth: 48, alignItems: "center", justifyContent: "center", borderRadius: theme.radius - 4, backgroundColor: c.raised, borderWidth: 1, borderColor: c.border },
  input: { color: c.text, backgroundColor: c.raised, borderColor: c.border, borderWidth: 1, borderRadius: theme.radius - 4, paddingHorizontal: theme.space(3), paddingVertical: theme.space(2.5), fontSize: theme.font.body },
  box: { width: 22, height: 22, borderRadius: 6, borderWidth: 1.5, borderColor: c.muted, alignItems: "center", justifyContent: "center" },
  boxOn: { backgroundColor: c.accent, borderColor: c.accent },
  check: { color: c.accentText, fontWeight: "900", fontSize: 14 },
  chip: { borderRadius: 999, borderWidth: 1, borderColor: c.border, paddingVertical: theme.space(1.5), paddingHorizontal: theme.space(3), backgroundColor: c.raised },
  chipOn: { backgroundColor: c.accent, borderColor: c.accent },
});
