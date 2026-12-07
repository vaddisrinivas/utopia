import { formatDistanceToNowStrict } from "date-fns";
import { Stack, router, useFocusEffect } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Pressable, ScrollView, Text, View, type ViewStyle } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { glyph } from "../renderer/kit";
import { theme } from "../renderer/theme";
import { Field, Icon, useToast } from "../renderer/ui";
import { catalog } from "../utopia/bundled";
import { library, type Listing } from "../utopia/device";
import { comingUp, homeStyle, isToday, when, widget } from "../utopia/home";
import type { UtopiaPackage } from "../utopia/package";

const c = theme.color;

const go = (id: string) => router.push({ pathname: "/app/[id]", params: { id } });
const small = { color: c.muted, fontSize: 12 } as const;
const frame: ViewStyle = { width: "100%", maxWidth: 520, alignSelf: "center", paddingHorizontal: 20 };
const dot = (n: number) => <View style={{ position: "absolute", top: -3, right: -3, minWidth: 16, height: 16, borderRadius: 8, backgroundColor: c.danger, alignItems: "center", justifyContent: "center", paddingHorizontal: 3 }}><Text style={{ color: "#fff", fontSize: 10, fontWeight: "800" }}>{n}</Text></View>;
const Btn = ({ icon, label, onPress, badge = 0 }: { icon: string; label: string; onPress: () => void; badge?: number }) => (
  <Pressable onPress={onPress} accessibilityLabel={label} hitSlop={8} style={{ padding: 6 }}>{glyph(icon, 22, c.text)}{badge > 0 && dot(badge)}</Pressable>
);

/** Everything the three layouts show, from your apps. */
function useHome() {
  const [apps, setApps] = useState<UtopiaPackage[]>([]);
  const [toast, say] = useToast();
  const reload = () => setApps(library.all());
  useFocusEffect(useCallback(() => {
    reload();
    void library.refresh();
    void library.sync().then((ok) => ok && reload()).catch(() => undefined);
  }, []));
  const use = library.usage(), byId = new Map(apps.map((a) => [a.utopia.id, a]));
  const ranked = [...apps].sort((a, b) => (use[b.utopia.id]?.n ?? 0) - (use[a.utopia.id]?.n ?? 0) || (use[b.utopia.id]?.at ?? 0) - (use[a.utopia.id]?.at ?? 0));
  const pins = library.pinned().flatMap((id) => (byId.has(id) ? [byId.get(id)!] : []));
  const favorites = pins.length ? pins.slice(0, 4) : ranked.slice(0, 4);
  const widgets = useMemo(() => [...pins, ...ranked].map(widget).filter((w) => w !== null), [apps]); // eslint-disable-line react-hooks/exhaustive-deps
  const soon = useMemo(() => comingUp(apps), [apps]);
  const recent = apps.filter((a) => use[a.utopia.id]).sort((a, b) => use[b.utopia.id].at - use[a.utopia.id].at);
  const news = library.inbox().filter((n) => n.at > Number(globalThis.localStorage.getItem("utopia:inboxSeen") ?? 0)).length;
  const pin = (a: UtopiaPackage) => { const was = library.pinned().includes(a.utopia.id); library.pin(a.utopia.id); reload(); say(was ? `Unpinned ${a.name}` : `Pinned ${a.name}`); };
  return { apps, ranked, favorites, widgets, soon, recent, news, pin, use, toast };
}
type Home = ReturnType<typeof useHome>;

const Tile = ({ a, h, w, size = 56 }: { a: UtopiaPackage; h: Home; w: number; size?: number }) => (
  <Pressable onPress={() => go(a.utopia.id)} onLongPress={() => h.pin(a)} accessibilityLabel={a.name} style={{ width: w, alignItems: "center", gap: 5, paddingVertical: 8 }}>
    <Icon icon={a.utopia.icon} color={a.utopia.color} size={size} />
    <Text numberOfLines={1} style={{ color: c.text, fontSize: 11, maxWidth: w - 4 }}>{a.name}</Text>
  </Pressable>
);

/** Search your apps and every app you could get (the built-in tools too). */
function Search({ q, setQ, h, onClose }: { q: string; setQ: (s: string) => void; h: Home; onClose?: () => void }) {
  const [all, setAll] = useState<Listing[]>([]);
  useEffect(() => void catalog().then(setAll), []);
  const s = q.trim().toLowerCase(), hit = (p: UtopiaPackage) => `${p.name} ${p.description}`.toLowerCase().includes(s);
  const mine = s ? h.apps.filter(hit).slice(0, 8) : [], more = s ? all.filter((p) => hit(p) && !library.get(p.utopia.id)).slice(0, 12) : [];
  const get = async (p: Listing) => { library.install(await library.fetchApp(p)); go(p.utopia.id); };
  return (
    <View style={{ gap: 6 }}>
      <View style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
        <Field style={{ flex: 1 }} value={q} onChangeText={setQ} autoFocus={!!onClose} placeholder="Search apps and tools" returnKeyType="search" onSubmitEditing={() => (mine[0] ? go(mine[0].utopia.id) : more[0] && get(more[0]))} />
        {onClose && <Pressable onPress={onClose} hitSlop={8}><Text style={{ color: c.accent, fontWeight: "600" }}>Cancel</Text></Pressable>}
      </View>
      {[...mine.map((p) => [p, "Open"] as const), ...more.map((p) => [p, "Get"] as const)].map(([p, act]) => (
        <Pressable key={p.utopia.id} onPress={() => (act === "Open" ? go(p.utopia.id) : get(p))} style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 6 }}>
          <Icon icon={p.utopia.icon} color={p.utopia.color} size={36} />
          <View style={{ flex: 1 }}><Text numberOfLines={1} style={{ color: c.text }}>{p.name}</Text><Text numberOfLines={1} style={small}>{p.description}</Text></View>
          <Text style={{ color: act === "Get" ? c.accent : c.muted, fontWeight: "600" }}>{act}</Text>
        </Pressable>
      ))}
      {s.length > 0 && !mine.length && !more.length && <Text style={small}>Nothing matches “{q.trim()}”.</Text>}
    </View>
  );
}

const Clock = () => {
  const [now, setNow] = useState(new Date());
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 15000); return () => clearInterval(t); }, []);
  return <Text style={{ color: c.text, fontSize: 44, fontWeight: "300", letterSpacing: -1, fontVariant: ["tabular-nums"] }}>{now.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}</Text>;
};
const today = () => new Date().toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });
const box: ViewStyle = { flex: 1, backgroundColor: c.surface, borderRadius: 20, padding: 14, gap: 2, minHeight: 104 };
const Stat = ({ w }: { w: NonNullable<ReturnType<typeof widget>> }) => (
  <Pressable style={box} onPress={() => go(w.app.utopia.id)}>
    <Text style={small}>{w.app.name}</Text>
    <Text style={{ color: c.text, fontSize: 26, fontWeight: "600" }}>{w.stats[0].value}</Text>
    <Text numberOfLines={1} style={small}>{w.stats[0].label}</Text>
    {w.stats[0].pct !== undefined && <View style={{ height: 4, borderRadius: 2, backgroundColor: c.raised, marginTop: 6 }}><View style={{ width: `${w.stats[0].pct * 100}%`, height: 4, borderRadius: 2, backgroundColor: w.app.utopia.color ?? c.accent }} /></View>}
  </Pressable>
);

/** B · Springboard: clock, two small widgets, pages of icons, a dock. */
function Springboard({ h }: { h: Home }) {
  const [w, setW] = useState(0), [page, setPage] = useState(0), [q, setQ] = useState<string | null>(null), pager = useRef<{ scrollTo(o: { x: number }): void }>(null);
  const fw = Math.min(w, w >= 700 ? 980 : 520), cols = Math.max(4, Math.floor((fw - 40) / 112)), cell = Math.floor((fw - 40) / cols), wide = [frame, { maxWidth: fw }]; // a big screen fits more across
  const next = h.soon[0], stats = h.widgets.slice(0, (cols > 4 ? 4 : 2) - (next ? 1 : 0));
  const grid = h.ranked.filter((a) => !h.favorites.includes(a)), first = cols * 3, per = cols * 6;
  const pages = [grid.slice(0, first), ...Array.from({ length: Math.ceil(Math.max(0, grid.length - first) / per) }, (_, i) => grid.slice(first + i * per, first + (i + 1) * per))];
  if (q !== null) return <ScrollView contentContainerStyle={[frame, { paddingTop: 12 }]} keyboardShouldPersistTaps="handled"><Search q={q} setQ={setQ} h={h} onClose={() => setQ(null)} /></ScrollView>;
  return (
    <View style={{ flex: 1 }} onLayout={(e) => setW(e.nativeEvent.layout.width)}>
      <View style={[wide, { flexDirection: "row", alignItems: "flex-end", paddingTop: 8 }]}>
        <View style={{ flex: 1 }}><Clock /><Text style={small}>{today()}</Text></View>
        <Btn icon={h.news ? "notifications-active" : "notifications-none"} label="Inbox" badge={h.news} onPress={() => router.push("/inbox")} />
        <Btn icon="auto-awesome" label="Ask across your apps" onPress={() => router.push("/chat")} />
        <Btn icon="settings" label="Settings" onPress={() => router.push("/settings")} />
      </View>
      {w > 0 && (
        <ScrollView ref={pager as never} horizontal pagingEnabled showsHorizontalScrollIndicator={false} scrollEventThrottle={64} onScroll={(e) => setPage(Math.round(e.nativeEvent.contentOffset.x / w))} style={{ flex: 1 }}>
          {pages.map((apps, i) => (
            <ScrollView key={i} style={{ width: w }} showsVerticalScrollIndicator={false} contentContainerStyle={[wide, { paddingTop: 14, paddingBottom: 130, gap: 10 }]}>
              {i === 0 && (stats.length > 0 || next) && (
                <View style={{ flexDirection: "row", gap: 10 }}>
                  {stats.map((s) => <Stat key={s.app.utopia.id} w={s} />)}
                  {next && (
                    <Pressable style={box} onPress={() => go(next.app.utopia.id)}>
                      <Text style={small}>Next</Text>
                      <Text numberOfLines={2} style={{ color: c.text, fontSize: 16, fontWeight: "600" }}>{next.text}</Text>
                      <Text style={[small, isToday(next.date) && { color: c.accent }]}>{when(next.date)} · {next.app.name}</Text>
                    </Pressable>
                  )}
                </View>
              )}
              <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
                {apps.map((a) => <Tile key={a.utopia.id} a={a} h={h} w={cell} />)}
                {i === pages.length - 1 && (
                  <Pressable onPress={() => router.push("/discover")} accessibilityLabel="Get more apps" style={{ width: cell, alignItems: "center", gap: 5, paddingVertical: 8 }}>
                    <View style={{ width: 56, height: 56, borderRadius: 16, borderWidth: 1, borderColor: c.border, borderStyle: "dashed", alignItems: "center", justifyContent: "center" }}>{glyph("add", 26, c.muted)}</View>
                    <Text style={{ color: c.muted, fontSize: 11 }}>Get more</Text>
                  </Pressable>
                )}
              </View>
            </ScrollView>
          ))}
        </ScrollView>
      )}
      <View style={{ position: "absolute", left: 0, right: 0, bottom: 16, alignItems: "center", gap: 10 }} pointerEvents="box-none">
        {pages.length > 1 && <View style={{ flexDirection: "row", gap: 6 }}>{pages.map((_, i) => <Pressable key={i} onPress={() => pager.current?.scrollTo({ x: i * w })} hitSlop={6} accessibilityLabel={`Page ${i + 1}`} style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: i === page ? c.text : c.border }} />)}</View>}
        <View style={{ flexDirection: "row", gap: 12, padding: 10, borderRadius: 26, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border }}>
          {h.favorites.map((a) => <Pressable key={a.utopia.id} onPress={() => go(a.utopia.id)} onLongPress={() => h.pin(a)} accessibilityLabel={a.name}><Icon icon={a.utopia.icon} color={a.utopia.color} size={48} /></Pressable>)}
          {([["search", "Search", () => setQ("")], [library.key() ? "add" : "lock-outline", "Create an app", () => router.push("/create")]] as const).map(([icon, label, on]) => (
            <Pressable key={label} onPress={on} accessibilityLabel={label} style={{ width: 48, height: 48, borderRadius: 14, backgroundColor: c.raised, alignItems: "center", justifyContent: "center" }}>{glyph(icon, 24, c.text)}</Pressable>
          ))}
        </View>
      </View>
    </View>
  );
}

const Row = ({ left, title, right, onPress, onLongPress }: { left: ReactNode; title: string; right?: string; onPress: () => void; onLongPress?: () => void }) => (
  <Pressable onPress={onPress} onLongPress={onLongPress} style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: c.border }}>
    {left}
    <Text numberOfLines={1} style={{ color: c.text, fontSize: 15, flex: 1 }}>{title}</Text>
    {right ? <Text style={{ color: c.muted, fontSize: 13, fontWeight: "600" }}>{right}</Text> : null}
  </Pressable>
);
const Label = ({ children }: { children: string }) => <Text style={{ color: c.muted, fontSize: 13, marginTop: 18, marginBottom: 2 }}>{children}</Text>;
const AppRow = ({ a, h, right }: { a: UtopiaPackage; h: Home; right?: string }) => <Row left={<Icon icon={a.utopia.icon} color={a.utopia.color} size={30} />} title={a.name} right={right} onPress={() => go(a.utopia.id)} onLongPress={() => h.pin(a)} />;
const ago = (h: Home, a: UtopiaPackage) => (h.use[a.utopia.id] ? formatDistanceToNowStrict(h.use[a.utopia.id].at, { addSuffix: true }) : undefined);

/** A · Index: a quiet page of lists — what's coming up, pinned apps with their numbers, everything else. */
function IndexPage({ h }: { h: Home }) {
  const [q, setQ] = useState("");
  return (
    <ScrollView contentContainerStyle={[frame, { paddingTop: 12, paddingBottom: 60 }]} keyboardShouldPersistTaps="handled">
      <View style={{ flexDirection: "row", alignItems: "center" }}>
        <View style={{ flex: 1 }}>
          <Text style={{ color: c.text, fontSize: 26, fontWeight: "700" }}>{new Date().toLocaleDateString(undefined, { weekday: "long" })}</Text>
          <Text style={small}>{h.soon.filter((s) => isToday(s.date)).length} things today{h.news ? ` · ${h.news} new in your inbox` : ""}</Text>
        </View>
        <Btn icon="notifications-none" label="Inbox" badge={h.news} onPress={() => router.push("/inbox")} />
        <Btn icon="auto-awesome" label="Ask across your apps" onPress={() => router.push("/chat")} />
        <Btn icon="settings" label="Settings" onPress={() => router.push("/settings")} />
      </View>
      <View style={{ marginTop: 14 }}><Search q={q} setQ={setQ} h={h} /></View>
      {!q && (
        <>
          {h.soon.length > 0 && <Label>Coming up</Label>}
          {h.soon.map((s) => <Row key={s.key} left={glyph("radio-button-unchecked", 18, c.muted)} title={s.text} right={`${when(s.date)} · ${s.app.name}`} onPress={() => go(s.app.utopia.id)} />)}
          <Label>Pinned</Label>
          {h.favorites.map((a) => { const w = h.widgets.find((x) => x.app === a); return <AppRow key={a.utopia.id} a={a} h={h} right={w ? `${w.stats[0].value} ${w.stats[0].label.toLowerCase()}` : undefined} />; })}
          <Label>{`All apps · ${h.apps.length}`}</Label>
          {h.ranked.filter((a) => !h.favorites.includes(a)).map((a) => <AppRow key={a.utopia.id} a={a} h={h} right={ago(h, a)} />)}
          <Row left={glyph("add", 22, c.accent)} title="Get more apps and tools" onPress={() => router.push("/discover")} />
        </>
      )}
    </ScrollView>
  );
}

/** C · Command: search first, quick actions, recent; all apps below. */
function Command({ h }: { h: Home }) {
  const [q, setQ] = useState("");
  return (
    <ScrollView contentContainerStyle={[frame, { paddingTop: 12, paddingBottom: 60, gap: 12 }]} keyboardShouldPersistTaps="handled">
      <View style={{ flexDirection: "row", justifyContent: "flex-end" }}>
        <Btn icon="notifications-none" label="Inbox" badge={h.news} onPress={() => router.push("/inbox")} />
        <Btn icon="settings" label="Settings" onPress={() => router.push("/settings")} />
      </View>
      <Text style={{ color: c.text, fontSize: 22, fontWeight: "700", textAlign: "center", marginTop: 24 }}>What do you want to do?</Text>
      <Search q={q} setQ={setQ} h={h} />
      {!q && (
        <>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            {([["Ask AI", "auto-awesome", "/chat"], ["Scan", "qr-code-scanner", "/scan"], ["Create an app", "add", "/create"], ["Discover", "apps", "/discover"]] as const).map(([label, icon, to]) => (
              <Pressable key={to} onPress={() => router.push(to)} style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingVertical: 8, paddingHorizontal: 12, borderRadius: 16, backgroundColor: c.surface }}>
                {glyph(icon, 16, c.text)}<Text style={{ color: c.text, fontSize: 13 }}>{label}</Text>
              </Pressable>
            ))}
          </View>
          {h.recent.length > 0 && <Label>Recent</Label>}
          {h.recent.slice(0, 6).map((a) => <AppRow key={a.utopia.id} a={a} h={h} right={ago(h, a)} />)}
          <Label>All apps</Label>
          <View style={{ flexDirection: "row", flexWrap: "wrap" }}>{h.ranked.map((a) => <Tile key={a.utopia.id} a={a} h={h} w={70} size={48} />)}</View>
        </>
      )}
    </ScrollView>
  );
}

/** Home: one of three layouts (Settings → Home screen). Long-press any app to pin it. */
export default function Home() {
  const h = useHome(), [style, setStyle] = useState(homeStyle());
  useFocusEffect(useCallback(() => setStyle(homeStyle()), []));
  const Layout = { springboard: Springboard, index: IndexPage, command: Command }[style] ?? Springboard;
  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1 }}>
      <Stack.Screen options={{ headerShown: false, title: "Utopia" }} />
      <Layout h={h} />
      {h.toast}
    </SafeAreaView>
  );
}
