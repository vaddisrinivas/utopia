import { createContext, createElement, useContext, useState, type ReactNode } from "react";
import {
  Modal as RNModal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text as RNText,
  TextInput,
  View,
  type ImageStyle,
  type ViewStyle,
} from "react-native";
import { BASIC_CATALOG_ID, type BasicComponentType } from "../a2ui";
import type { ComponentRenderer, NodeApi, RendererCatalog } from "./Surface";
import RNSlider from "@react-native-community/slider";
import { Image as XImage, type ImageContentFit } from "expo-image";
import { glyph, KIT, md } from "./kit";
import { theme } from "./theme";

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
  return text ? <RNText style={s.label}>{text}</RNText> : null;
}

/** Plain text, or markdown (headings, **bold**, lists, links, bare URLs) when it looks like markdown. */
const MDISH = /[*_#`[]|https?:\/\/|^\s*([-+]|\d+\.)\s/m;
const Text: ComponentRenderer = ({ def, node }) => {
  const t = node.string(def.text), base = def.variant === "caption" ? s.caption : s.body;
  return <View style={node.style} {...node.a11y}>{MDISH.test(t) ? md(t, base) : <RNText style={base}>{t}</RNText>}</View>;
};

const Image: ComponentRenderer = ({ def, node }) => !node.string(def.url) ? null : (
  <XImage
    source={{ uri: node.string(def.url) }}
    contentFit={def.fit === "scaleDown" ? "scale-down" : ((def.fit as ImageContentFit) ?? "cover")}
    accessibilityLabel={node.string(def.description)}
    style={[s.image, IMAGE_SIZE[String(def.variant)] ?? IMAGE_SIZE.mediumFeature, node.style]}
    {...node.a11y}
  />
);

const Icon: ComponentRenderer = ({ def, node }) => {
  const name = node.string(def.name);
  return <View style={node.style} aria-label={name} {...node.a11y}>{glyph(MI[name] ?? name.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`), 22)}</View>;
};

/** Video and audio go through the kit's Media: expo-video or YouTube, tap-to-load for undeclared hosts. */
const Media = (height: number): ComponentRenderer => (p) => <KIT.Media {...p} def={{ height, ...p.def }} />;

const flex = (direction: "row" | "column"): ComponentRenderer =>
  function Flex({ def, node }) {
    return (
      <View
        style={[
          direction === "row" ? s.row : s.column,
          { justifyContent: JUSTIFY[String(def.justify)] ?? "flex-start", alignItems: ALIGN[String(def.align)] ?? (direction === "row" ? "center" : "stretch") },
          node.style,
        ]}
        {...node.a11y}
      >
        {node.children(def.children)}
      </View>
    );
  };

const List: ComponentRenderer = ({ def, node }) => {
  const horizontal = def.direction === "horizontal";
  return (
    <ScrollView
      horizontal={horizontal}
      style={node.style}
      contentContainerStyle={[horizontal ? s.row : s.column, { alignItems: ALIGN[String(def.align)] ?? (horizontal ? "center" : "stretch") }]}
      {...node.a11y}
    >
      {node.children(def.children)}
    </ScrollView>
  );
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
            <RNText style={[s.body, i === active && s.bold]}>{node.string(t.title)}</RNText>
          </Pressable>
        ))}
      </View>
      {current ? node.child(current.child) : null}
    </View>
  );
};

const Modal: ComponentRenderer = ({ def, node }) => {
  const [open, setOpen] = useState(false);
  return (
    <View style={node.style} {...node.a11y}>
      <ModalTrigger.Provider value={() => setOpen(true)}>
        <Pressable onPress={() => setOpen(true)}>{node.child(def.trigger)}</Pressable>
      </ModalTrigger.Provider>
      <RNModal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <View style={s.backdrop}>
          <View style={[s.card, s.modal]}>
            {node.child(def.content)}
            <Pressable style={[s.button, s.buttonBorderless]} onPress={() => setOpen(false)} role="button">
              <RNText style={s.buttonTextBorderless}>Close</RNText>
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
  const variant = String(def.variant ?? "default");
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
        variant === "primary" ? s.buttonPrimary : variant === "borderless" ? s.buttonBorderless : s.buttonDefault,
        pressed && { opacity: 0.8 },
        disabled && { opacity: 0.4 },
        node.style,
      ]}
      {...node.a11y}
    >
      <ButtonTextColor.Provider value={variant === "primary" ? c.accentText : variant === "borderless" ? c.accent : c.text}>
        {node.child(def.child)}
      </ButtonTextColor.Provider>
    </Pressable>
  );
};
const ButtonTextColor = createContext<string | null>(null);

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
        onChangeText={(t) => (setTouched(true), node.write(def.value, t))}
        onBlur={() => setTouched(true)}
        placeholder={node.string(def.placeholder)}
        placeholderTextColor={c.muted}
        multiline={variant === "longText"}
        secureTextEntry={variant === "obscured"}
        keyboardType={variant === "number" ? "decimal-pad" : "default"}
        aria-label={node.string(def.label)}
        style={[s.input, { flex: 1 }, variant === "longText" && { minHeight: 96, textAlignVertical: "top" }]}
        {...node.a11y}
      />
      {variant === "number" ? (
        <>
          {(["−", "+"] as const).map((sign) => (
            <Pressable key={sign} role="button" aria-label={`${sign === "+" ? "Increase" : "Decrease"} ${node.string(def.label)}`} onPress={() => (setTouched(true), node.write(def.value, String(Math.round(((Number(value) || 0) + (sign === "+" ? 1 : -1)) * 1000) / 1000)))} style={s.step}>
              <RNText style={[s.body, { fontSize: 22 }]}>{sign}</RNText>
            </Pressable>
          ))}
        </>
      ) : null}
      </View>
      <Errors node={node} show={touched || value !== ""} />
    </View>
  );
};

const CheckBox: ComponentRenderer = ({ def, node }) => {
  const checked = node.bool(def.value);
  return (
    <View style={node.style}>
      <Pressable role="checkbox" aria-checked={checked} onPress={() => node.write(def.value, !checked)} style={s.row} {...node.a11y}>
        <View style={[s.box, checked && s.boxOn]}>{checked ? <RNText style={s.check}>✓</RNText> : null}</View>
        <RNText style={s.body}>{node.string(def.label)}</RNText>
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
  return (
    <View style={[s.field, node.style]} role={multiple ? "group" : "radiogroup"} {...node.a11y}>
      <Label text={node.string(def.label)} />
      {def.filterable === true ? (
        <TextInput value={filter} onChangeText={setFilter} placeholder="Filter…" placeholderTextColor={c.muted} style={s.input} />
      ) : null}
      <View style={[s.row, s.wrap]}>
        {visible.map((o) => {
          const v = String(o.value);
          const on = selected.includes(v);
          return (
            <Pressable key={v} role={multiple ? "checkbox" : "radio"} aria-checked={on} onPress={() => toggle(v)} style={[s.chip, on && s.chipOn]}>
              <RNText style={[s.body, on && { color: c.accentText }]}>{node.string(o.label)}</RNText>
            </Pressable>
          );
        })}
      </View>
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
                <RNText style={stars ? { fontSize: 32, color: on ? "#ffc947" : c.border } : [s.body, on && { color: c.accentText }]}>{stars ? "★" : n}</RNText>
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
  const d = !v ? null : new Date(time && !date ? `2000-01-01T${v}` : date && !time ? `${v}T12:00` : v);
  const ok = d && !isNaN(+d);
  const put = (x: Date) => node.write(def.value, type === "date" ? ymd(x) : type === "time" ? hm(x) : `${ymd(x)}T${hm(x)}`);
  const pretty = !ok ? "Pick…" : [date && d.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric", ...(d.getFullYear() !== new Date().getFullYear() && { year: "numeric" }) }), time && d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })].filter(Boolean).join(" · ");
  const label = node.string(def.label);
  const quick: [string, number][] = date ? [["Today", 0], ["Tomorrow", 1], ["Next week", 7]] : [];
  return (
    <View style={[s.field, node.style]}>
      <Label text={label} />
      {Platform.OS === "web" ? (
        createElement("input", { type, value: v, "aria-label": label || type, onChange: (e: { target: { value: string } }) => node.write(def.value, e.target.value), style: { color: c.text, background: c.raised, border: `1px solid ${c.border}`, borderRadius: theme.radius - 4, padding: "10px 12px", fontSize: theme.font.body, colorScheme: "dark", fontFamily: "inherit" } })
      ) : (
        <Pressable role="button" aria-label={label} onPress={() => setOpen(!open)} style={s.input} {...node.a11y}>
          <RNText style={[s.body, !ok && { color: c.muted }]}>{pretty}</RNText>
        </Pressable>
      )}
      {open && Picker ? (
        <Picker value={ok ? d : new Date()} mode={type === "datetime-local" ? (Platform.OS === "ios" ? "datetime" : "date") : type} display={Platform.OS === "ios" ? (type === "time" ? "spinner" : "inline") : "default"} themeVariant="dark"
          onChange={(e: { type: string }, x?: Date) => (setOpen(Platform.OS === "ios"), e.type === "set" && x && put(x))} />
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

/** Text inside a Button inherits the button's text color. */
const ButtonAwareText: ComponentRenderer = (props) => {
  const color = useContext(ButtonTextColor);
  if (!color) return Text(props);
  return <RNText style={[s.body, s.bold, { color }, props.node.style]}>{props.node.string(props.def.text)}</RNText>;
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

const s = StyleSheet.create({
  body: { color: c.text, fontSize: theme.font.body, lineHeight: 22 },
  caption: { color: c.muted, fontSize: theme.font.caption },
  bold: { fontWeight: "700" },
  label: { color: c.muted, fontSize: theme.font.caption, fontWeight: "600", textTransform: "uppercase", letterSpacing: 0.6 },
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
  backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.6)", alignItems: "center", justifyContent: "center", padding: theme.space(6) },
  modal: { minWidth: 280, maxWidth: 560, gap: theme.space(3) },
  button: { borderRadius: theme.radius, paddingVertical: theme.space(2.5), paddingHorizontal: theme.space(4), alignItems: "center", justifyContent: "center" },
  buttonDefault: { backgroundColor: c.raised, borderColor: c.border, borderWidth: 1 },
  buttonPrimary: { backgroundColor: c.accent },
  buttonBorderless: { backgroundColor: "transparent" },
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
