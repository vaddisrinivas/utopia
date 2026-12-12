import { Stack, router, useFocusEffect } from "expo-router";
import { useReduceMotion } from "../renderer/motion";
import { useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View, type ViewStyle } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { glyph } from "../renderer/kit";
import { appColor, theme } from "../renderer/theme";
import { Banner, Btn, Field, held, Icon, IconBtn, Row, Section, SideNav, Tile } from "../renderer/ui";
import { useAppMenu } from "../shell/AppMenu";
import { AppIcon } from "../shell/AppIcon";
import { SyncDot } from "../shell/SyncDot";
import { Fold, FolderIcon, shelve, type Shelf } from "../shell/Folders";
import { listen } from "../shell/undo";
import { catalog } from "../utopia/bundled";
import { library, type Listing } from "../utopia/device";
import { searchApps } from "../utopia/search";
import { awayOf, hideAway, parked, type Away } from "../utopia/resume";
import { archived, bigWidgets, comingUp, homeCards, find as findData, gridMetrics, homeBackground, homeStyle, installed, isToday, onHome, showLabels, when, widget, type Widget } from "../utopia/home";
import { Image } from "expo-image";
import type { UtopiaPackage } from "../utopia/package";
import { soloLive } from "../utopia/solo";
import { onMode, plainHome, showsWidget, shownApps } from "../utopia/modes";
import { hidden, hiddenRoute } from "../utopia/bundle";
import { ago as agoText, fmtDate, fmtTime, t as tr } from "../shell/strings";
import { localize, w as tw } from "../shell/strings/localize";

const { color: c, size: t, round: r, space: s } = theme;

const go = (id: string, screen?: string) => screen ? router.push({ pathname: "/app/[id]/[screen]", params: { id, screen } }) : router.push({ pathname: "/app/[id]", params: { id } });
const small = { color: c.muted, fontSize: t.sm } as const;
const frame: ViewStyle = { width: "100%", maxWidth: 520, alignSelf: "center", paddingHorizontal: s(5) };

/** Everything the three layouts show, from your apps. */
function useHome() {
  const [apps, setApps] = useState<UtopiaPackage[]>([]);
  const reload = () => setApps(shownApps(installed()).map((a) => localize(a))); // the mode on (modes.ts) may show only some
  useEffect(() => listen(reload), []); // an Undo while you're here
  useEffect(() => onHome(reload), []); // a pin, a folder change
  useEffect(() => onMode(reload), []); // a mode switched on or off
  useFocusEffect(useCallback(() => {
    reload();
    void library.refresh();
    void library.sync().then((ok) => ok && reload()).catch(() => undefined);
  }, []));
  const use = library.usage(), put = archived(), live = apps.filter((a) => !put.includes(a.utopia.id)), byId = new Map(live.map((a) => [a.utopia.id, a])); // archived apps stay in `apps` (search) but not on the grid or lists
  const ranked = [...live].sort((a, b) => (use[b.utopia.id]?.n ?? 0) - (use[a.utopia.id]?.n ?? 0) || (use[b.utopia.id]?.at ?? 0) - (use[a.utopia.id]?.at ?? 0));
  const pins = library.pinned().flatMap((id) => (byId.has(id) ? [byId.get(id)!] : []));
  const favorites = pins.length ? pins.slice(0, 4) : ranked.slice(0, 4);
  // Widgets only for the apps a layout shows (each also kept until its data changes): an app's, or the first `n`, pinned apps first.
  const { widgetOf, widgets } = useMemo(() => {
    const got = new Map<UtopiaPackage, Widget | null>(), order = [...new Set([...pins, ...ranked])];
    const widgetOf = (a: UtopiaPackage) => (got.has(a) ? got.get(a)! : got.set(a, showsWidget(a.utopia.id) ? widget(a) : null).get(a)!);
    return { widgetOf, widgets: (n: number) => { const out: Widget[] = []; for (let i = 0; i < order.length && out.length < n; i++) { const w = widgetOf(order[i]); if (w) out.push(w); } return out; } };
  }, [apps]); // eslint-disable-line react-hooks/exhaustive-deps
  const plain = plainHome(), soon = useMemo(() => (plain ? [] : comingUp(apps)), [apps, plain]), cards = plain ? [] : homeCards(apps); // each card is kept until its app or data changes
  const recent = apps.filter((a) => use[a.utopia.id]).sort((a, b) => use[b.utopia.id].at - use[a.utopia.id].at);
  const news = library.inbox().filter((n) => !n.info && n.at > Number(globalThis.localStorage.getItem("utopia:inboxSeen") ?? 0)).length + library.conflicts().filter((c) => !c.done).length; // and every conflict still to settle
  const away = awayOf({ inbox: library.inbox(), changed: (since) => library.ids().filter((id) => library.history(id)[0]?.why === "Before a sync" && library.history(id)[0].at > since) }), [, setHide] = useState(0), put2 = parked().filter((p) => byId.has(p.app)); // while you were away, and what you set aside
  const { shelves, loose } = shelve(ranked); // apps in a folder (a built-in tool in Tools) show in it
  return { apps, ranked, away, hideAway: (a: Away) => (hideAway(a), setHide((n) => n + 1)), parked: put2, favorites, widgets, widgetOf, soon, cards, recent, news, use, shelves, loose, menu: useAppMenu() };
}
type Home = ReturnType<typeof useHome>;

/** An icon on a grid without its name under it (labels off): the icon alone, centred in the cell. */
const Bare = ({ w, label, onPress, onHold, children }: { w: number; label: string; onPress: () => void; onHold: () => void; children: ReactNode }) => (
  <Pressable onPress={onPress} {...held(onHold)} accessibilityLabel={label} style={{ width: w, alignItems: "center", paddingVertical: s(2) }}>{children}</Pressable>
);
const AppTile = ({ a, h, w, size = 56, labels = true }: { a: UtopiaPackage; h: Home; w: number; size?: number; labels?: boolean }) =>
  labels ? (
    <Tile label={a.name} width={w} onPress={() => go(a.utopia.id)} onLongPress={() => h.menu.app(a)}><AppIcon app={a} size={size} /></Tile>
  ) : (
    <Bare w={w} label={a.name} onPress={() => go(a.utopia.id)} onHold={() => h.menu.app(a)}><AppIcon app={a} size={size} /></Bare>
  );
/** A folder on a grid: four of its apps in one icon; opens to its apps, Rename and Delete. */
const FolderTile = ({ f, h, w, size = 56, labels = true }: { f: Shelf; h: Home; w: number; size?: number; labels?: boolean }) =>
  labels ? (
    <Tile label={f.name} accessibilityLabel={tw("Folder {name}", { name: f.name })} width={w} onPress={() => h.menu.folder(f)} onLongPress={() => h.menu.folder(f)}><FolderIcon f={f} size={size} /></Tile>
  ) : (
    <Bare w={w} label={tw("Folder {name}", { name: f.name })} onPress={() => h.menu.folder(f)} onHold={() => h.menu.folder(f)}><FolderIcon f={f} size={size} /></Bare>
  );
const isApp = (x: UtopiaPackage | Shelf): x is UtopiaPackage => "utopia" in x;
/** Chat is the way in: Home's box and bar hand what you type to Ask Utopia. */
const chat = () => !hiddenRoute("/chat"), ask = (q = "") => q.trim() ? router.push({ pathname: "/chat", params: { q: q.trim() } }) : router.push("/chat");
const AskBar = () => chat() ? (
  <Pressable role="button" accessibilityLabel={tr("launch.ask")} onPress={() => ask()} style={{ flexDirection: "row", alignItems: "center", gap: s(2), alignSelf: "stretch", marginHorizontal: s(4), paddingHorizontal: s(4), paddingVertical: s(3), borderRadius: r.pill, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border }}>
    {glyph("auto-awesome", 20, c.accent)}<Text style={{ color: c.muted, fontSize: t.md }}>{tr("launch.ask")}…</Text>
  </Pressable>
) : null;
/** "Since you were away" (collapsible) and the apps you parked with a note: quiet lines at the top of Home. */
const HomeNotes = ({ h }: { h: Home }) => (!h.away && !h.parked.length ? null : (
  <View style={{ gap: s(2) }}>
    {h.away && (
      <Row line left={glyph("history", 18, c.muted)} title={tw("Since you were away")}
        sub={<Text style={small}>{[h.away.inbox ? tw("{n} new in your inbox", { n: h.away.inbox }) : "", h.away.changed.length ? tw("{n} apps changed on your other devices", { n: h.away.changed.length }) : ""].filter(Boolean).join(" · ")}</Text>}
        right={tw("Hide")} onPress={() => h.hideAway(h.away!)} onLongPress={() => router.push("/inbox")} accessibilityLabel={tw("Since you were away: hide")} />
    )}
    {h.parked.map((p) => { const a = h.apps.find((x) => x.utopia.id === p.app)!; return <Row line key={p.app} left={<AppIcon app={a} size={28} />} title={tw("Parked: {name}", { name: a.name })} sub={<Text style={small}>{p.note}</Text>} onPress={() => go(p.app)} />; })}
  </View>
));
/** The top-right buttons every layout has. */
const Head = ({ h, ask = true }: { h: Home; ask?: boolean }) => (
  <>
    <IconBtn icon="search" label={tr("launch.searchApps")} onPress={() => router.push("/find")} />
    <IconBtn icon={h.news ? "notifications-active" : "notifications-none"} label={tr("nav.inbox")} badge={h.news} onPress={() => router.push("/inbox")} />
    {ask && <IconBtn icon="auto-awesome" label={tr("nav.chat")} onPress={() => router.push("/chat")} />}
    <IconBtn icon="settings" label={tr("settings.title")} onPress={() => router.push("/settings")} />
  </>
);

/** Search your apps, your folders (by name) and every app you could get (the built-in tools too). */
function Search({ q, setQ, h, onClose }: { q: string; setQ: (s: string) => void; h: Home; onClose?: () => void }) {
  const [all, setAll] = useState<Listing[]>([]), [failed, setFailed] = useState({ q: "", msg: "" }); // for the search it happened in
  useEffect(() => void catalog().then(setAll), []);
  const [dq, setDq] = useState("");
  useEffect(() => { const id = setTimeout(() => setDq(q), 150); return () => clearTimeout(id); }, [q]); // typing stays smooth
  const data = useMemo(() => (dq.trim() ? findData(dq, h.apps) : { hits: [], more: false }), [dq, h.apps]);
  /* mine: by name, then by what each app says it is for (searchApps) */ const find = q.trim().toLowerCase(), hit = (p: UtopiaPackage) => `${p.name} ${p.description}`.toLowerCase().includes(find);
  const mine = find ? [...new Set([...h.apps.filter(hit), ...searchApps(h.apps, find)])].slice(0, 8) : [], more = find ? all.filter((p) => hit(p) && !library.get(p.utopia.id)).slice(0, 12) : [];
  const shelf = find ? h.shelves.filter((f) => f.name.toLowerCase().includes(find)) : [];
  const shown = find && dq.trim() === q.trim() ? data.hits : []; // not the last letters' hits
  const get = async (p: Listing) => {
    try {
      library.install(await library.fetchApp(p));
      go(p.utopia.id);
    } catch (e) {
      setFailed({ q, msg: (e as Error).message.split("\n")[0] }); // a download that doesn't match its listing, a refused publisher, no network
    }
  };
  return (
    <View style={{ gap: s(3) }}>
      <Row>
        <Field style={{ flex: 1 }} value={q} onChangeText={setQ} autoFocus={!!onClose} placeholder={chat() ? tr("launch.searchAsk") : tr("launch.searchTools")} returnKeyType="search" onSubmitEditing={() => (mine[0] ? go(mine[0].utopia.id) : shelf[0] ? h.menu.folder(shelf[0]) : more[0] ? get(more[0]) : shown[0] ? go(shown[0].app.utopia.id) : ask(q))} />
        {onClose && <Pressable onPress={onClose} hitSlop={s(2)}><Text style={{ color: c.accent, fontSize: t.md, fontWeight: "600" }}>{tr("common.cancel")}</Text></Pressable>}
      </Row>
      {failed.msg && failed.q === q ? <Banner>{failed.msg}</Banner> : null}
      {chat() && find.length > 0 && <Row onPress={() => ask(q)} left={<Icon size={36}>{glyph("auto-awesome", 20, c.accent)}</Icon>} title={tr("launch.askQ", { q: q.trim() })} sub={<Text style={small}>{tr("launch.askSub")}</Text>} />}
      {[...mine.map((p) => [p, "Open"] as const), ...shelf.map((f) => [f, "Open"] as const), ...more.map((p) => [p, "Get"] as const)].map(([p, act]) => isApp(p) ? (
        <Row key={p.utopia.id} onPress={() => (act === "Open" ? go(p.utopia.id) : get(p))} left={<AppIcon app={p} size={36} />} title={p.name}
          sub={<Text numberOfLines={1} style={small}>{p.description}</Text>} right={<Text style={{ color: act === "Get" ? c.accent : c.muted, fontSize: t.md, fontWeight: "600" }}>{tr(act === "Get" ? "launch.get" : "launch.open")}</Text>} />
      ) : (
        <Row key={`folder:${p.id}`} onPress={() => h.menu.folder(p)} onLongPress={() => h.menu.folder(p)} accessibilityLabel={tw("Folder {name}", { name: p.name })} left={<FolderIcon f={p} size={36} />} title={p.name}
          sub={<Text numberOfLines={1} style={small}>{tw("Folder")} · {p.list.length === 1 ? tw("1 app") : tw("{n} apps", { n: p.list.length })}</Text>} right={<Text style={{ color: c.muted, fontSize: t.md, fontWeight: "600" }}>{tw(act)}</Text>} />
      ))}
      {shown.map((x, i) => <Row key={`hit:${i}`} onPress={() => go(x.app.utopia.id)} accessibilityLabel={tw("{text} in {app}", { text: x.text, app: x.app.name })} left={<AppIcon app={x.app} size={36} />} title={x.text} sub={<Text numberOfLines={1} style={small}>{x.app.name}</Text>} />)}
      {shown.length > 0 && data.more && <Text style={small}>{tw("more…")}</Text>}
      {!chat() && find.length > 0 && !mine.length && !shelf.length && !more.length && !shown.length && dq.trim() === q.trim() && <Text style={small}>{tw("Nothing matches “{q}”.", { q: q.trim() })}</Text>}
    </View>
  );
}

const Clock = () => {
  const [now, setNow] = useState(new Date());
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 15000); return () => clearInterval(t); }, []);
  return <Text style={{ color: c.text, fontSize: 44, fontWeight: "300", letterSpacing: -1, fontVariant: ["tabular-nums"] }}>{fmtTime(now)}</Text>;
};
const today = () => fmtDate(new Date(), { weekday: "short", day: "numeric", month: "short" });
const box: ViewStyle = { flex: 1, backgroundColor: c.surface, borderRadius: r.lg, padding: s(4), gap: s(1), minHeight: 104 };
/** The widget tile, taller with a bigger number when the home's "larger tiles" is on. */
const boxOf = (big: boolean): ViewStyle => (big ? { ...box, minHeight: 150, padding: s(5) } : box);
const Stat = ({ w, big = false }: { w: NonNullable<ReturnType<typeof widget>>; big?: boolean }) => (
  <Pressable role="button" style={boxOf(big)} onPress={() => go(w.app.utopia.id)}>
    <Text style={small}>{w.app.name}</Text>
    <Text style={{ color: c.text, fontSize: big ? 36 : t.xl, fontWeight: "600" }}>{w.stats[0].value}</Text>
    <Text numberOfLines={1} style={small}>{w.stats[0].label}</Text>
    {w.stats[0].pct !== undefined && <View style={{ height: s(1), borderRadius: r.pill, backgroundColor: c.raised, marginTop: s(1) }}><View style={{ width: `${w.stats[0].pct * 100}%`, height: s(1), borderRadius: r.pill, backgroundColor: w.app.utopia.color ? appColor(w.app.utopia.color) : c.accent }} /></View>}
  </Pressable>
);

/** B · Springboard: clock, two small widgets, pages of icons, a dock. */
function Springboard({ h }: { h: Home }) {
  const [w, setW] = useState(0), [page, setPage] = useState(0), [q, setQ] = useState<string | null>(null), still = useReduceMotion(), pager = useRef<{ scrollTo(o: { x: number; animated?: boolean }): void }>(null);
  const gm = gridMetrics(), labels = showLabels(), big = bigWidgets(), side = useContext(SideNav); // the sidebar shows (app/_layout `rail`): no icon row or dock repeating it
  const fw = Math.min(w, w >= 700 ? 980 : 520), cols = Math.max(gm.cols, Math.floor((fw - 40) / gm.min)), cell = Math.floor((fw - 40) / cols), wide = [frame, { maxWidth: fw }]; // a big screen fits more across
  const next = h.soon[0], stats = h.widgets((cols > 4 ? 4 : 2) - (next ? 1 : 0));
  const grid = [...h.shelves, ...h.loose.filter((a) => !h.favorites.includes(a))], first = cols * 3, per = cols * 6;
  const pages = [grid.slice(0, first), ...Array.from({ length: Math.ceil(Math.max(0, grid.length - first) / per) }, (_, i) => grid.slice(first + i * per, first + (i + 1) * per))];
  if (q !== null) return <ScrollView contentContainerStyle={[frame, { paddingTop: s(3) }]} keyboardShouldPersistTaps="handled"><Search q={q} setQ={setQ} h={h} onClose={() => setQ(null)} /></ScrollView>;
  return (
    <View style={{ flex: 1 }} onLayout={(e) => setW(e.nativeEvent.layout.width)}>
      <View style={[wide, { flexDirection: "row", alignItems: "center", paddingTop: s(2) }]}>
        <View style={{ flex: 1 }}><Clock /><Text style={small}>{today()}</Text><SyncDot /></View>
        {!side && <Head h={h} ask={!chat()} /* the Ask bar below is the way in */ />}
      </View>
      {w > 0 && (
        <ScrollView ref={pager as never} horizontal pagingEnabled showsHorizontalScrollIndicator={false} scrollEventThrottle={64} onScroll={(e) => setPage(Math.round(e.nativeEvent.contentOffset.x / w))} style={{ flex: 1 }}>
          {pages.map((apps, i) => (
            <ScrollView key={i} style={{ width: w }} showsVerticalScrollIndicator={false} contentContainerStyle={[wide, { paddingTop: s(4), paddingBottom: chat() ? 190 : 130, gap: s(3) }]}>
              {i === 0 && <HomeNotes h={h} />}
              {i === 0 && (stats.length > 0 || next) && (
                <View style={{ flexDirection: "row", gap: s(3) }}>
                  {stats.map((x) => <Stat key={x.app.utopia.id} w={x} big={big} />)}
                  {next && (
                    <Pressable role="button" style={boxOf(big)} onPress={() => go(next.app.utopia.id)}>
                      <Text style={small}>{tr("launch.next")}</Text>
                      <Text numberOfLines={2} style={{ color: c.text, fontSize: big ? t.xl : t.lg, fontWeight: "600" }}>{next.text}</Text>
                      <Text style={[small, isToday(next.date) && { color: c.accent }]}>{when(next.date)} · {next.app.name}</Text>
                    </Pressable>
                  )}
                </View>
              )}
              <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
                {apps.map((x) => (isApp(x) ? <AppTile key={x.utopia.id} a={x} h={h} w={cell} size={gm.icon} labels={labels} /> : <FolderTile key={x.id} f={x} h={h} w={cell} size={gm.icon} labels={labels} />))}
                {i === pages.length - 1 && !hidden("discover") && <Tile label={tr("launch.getMore")} accessibilityLabel={tr("nav.discover")} dim width={cell} onPress={() => router.push("/discover")}><Icon dashed size={gm.icon}>{glyph("add", 26, c.muted)}</Icon></Tile>}
              </View>
            </ScrollView>
          ))}
        </ScrollView>
      )}
      <View style={{ position: "absolute", left: 0, right: 0, bottom: s(4), alignItems: "center", gap: s(3) }} pointerEvents="box-none">
        <View style={{ maxWidth: 520, width: "100%" }}><AskBar /></View>
        {pages.length > 1 && <View style={{ flexDirection: "row", gap: s(2) }}>{pages.map((_, i) => <Pressable key={i} onPress={() => pager.current?.scrollTo({ x: i * w, animated: !still })} hitSlop={s(3)} accessibilityLabel={tw("Page {n}", { n: i + 1 })} style={{ padding: s(2) }}><View style={{ width: 6, height: 6, borderRadius: r.pill, backgroundColor: i === page ? c.text : c.border }} /></Pressable>)}</View>}
        {!side && <View style={{ flexDirection: "row", gap: s(2), padding: s(1.5), borderRadius: r.lg, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border }}>{/* six fit inside the Ask bar's width on a phone */}
          {h.favorites.map((a) => <Pressable key={a.utopia.id} onPress={() => go(a.utopia.id)} {...held(() => h.menu.app(a))} accessibilityLabel={a.name}><AppIcon app={a} size={48} /></Pressable>)}
          {([["search", tr("launch.search"), () => setQ("")], ["add", tr("nav.create"), () => router.push("/create")]] as const).map(([icon, label, on]) => (
            <Pressable key={label} role="button" onPress={on} accessibilityLabel={label}><Icon size={48}>{glyph(icon, 24, c.text)}</Icon></Pressable>
          ))}
        </View>}
      </View>
    </View>
  );
}

const AppRow = ({ a, h, right }: { a: UtopiaPackage; h: Home; right?: string }) => <Row line left={<AppIcon app={a} size={32} />} title={a.name} right={right} onPress={() => go(a.utopia.id)} onLongPress={() => h.menu.app(a)} />;
const ago = (h: Home, a: UtopiaPackage) => (h.use[a.utopia.id] ? agoText(h.use[a.utopia.id].at) : undefined);

/** A · Index: a quiet page of lists — what's coming up, pinned apps with their numbers, everything else. */
function IndexPage({ h }: { h: Home }) {
  const [q, setQ] = useState("");
  return (
    <ScrollView contentContainerStyle={[frame, { paddingTop: s(3), paddingBottom: s(15) }]} keyboardShouldPersistTaps="handled">
      <View style={{ flexDirection: "row", alignItems: "center" }}>
        <View style={{ flex: 1 }}>
          <Text style={{ color: c.text, fontSize: t.xl, fontWeight: "700" }}>{fmtDate(new Date(), { weekday: "long" })}</Text>
          <Text style={small}>{tw("{n} things today", { n: h.soon.filter((x) => isToday(x.date)).length })}{h.news ? ` · ${tw("{n} new in your inbox", { n: h.news })}` : ""}</Text>
        </View>
        <Head h={h} />
      </View>
      <View style={{ marginTop: s(4) }}><Search q={q} setQ={setQ} h={h} /></View>
      {!q && (
        <>
          <HomeNotes h={h} />
          {h.cards.map((x) => (
            <Section bare key={x.app.utopia.id} title={x.title}>
              <Row line left={<AppIcon app={x.app} size={28} />} title={x.stats.map((s) => `${s.value} ${s.label}`.trim()).join(" · ")} onPress={() => go(x.to.id, x.to.screen)} />
            </Section>
          ))}
          {h.soon.length > 0 && !hidden("home/comingUp") && (
            <Section bare title={tr("launch.comingUp")}>
              {h.soon.map((x) => <Row line key={x.key} left={glyph("radio-button-unchecked", 18, c.muted)} title={x.text} right={`${when(x.date)} · ${x.app.name}`} onPress={() => go(x.app.utopia.id)} />)}
            </Section>
          )}
          <Section bare title={tr("launch.pinned")}>
            {h.favorites.map((a) => { const w = h.widgetOf(a); return <AppRow key={a.utopia.id} a={a} h={h} right={w ? `${w.stats[0].value} ${w.stats[0].label.toLowerCase()}` : undefined} />; })}
          </Section>
          <Section bare title={`${tr("launch.all")} · ${h.apps.length}`}>
            {h.loose.filter((a) => !h.favorites.includes(a)).map((a) => <AppRow key={a.utopia.id} a={a} h={h} right={ago(h, a)} />)}
            {h.shelves.map((f) => <Fold key={f.id} f={f} onHold={() => h.menu.folder(f)} row={(a) => <AppRow a={a} h={h} right={ago(h, a)} />} />)}
            {!hidden("discover") && <Row line left={glyph("add", 22, c.accent)} title={tr("launch.getMoreTools")} onPress={() => router.push("/discover")} />}
          </Section>
        </>
      )}
    </ScrollView>
  );
}

/** C · Command: search first, quick actions, recent; all apps below. */
function Command({ h }: { h: Home }) {
  const [q, setQ] = useState("");
  return (
    <ScrollView contentContainerStyle={[frame, { paddingTop: s(3), paddingBottom: s(15), gap: s(3) }]} keyboardShouldPersistTaps="handled">
      <View style={{ flexDirection: "row", justifyContent: "flex-end" }}>
        <Head h={h} ask={false} />
      </View>
      <Text style={{ color: c.text, fontSize: t.xl, fontWeight: "700", textAlign: "center", marginTop: s(6) }}>{tr("launch.what")}</Text>
      <Search q={q} setQ={setQ} h={h} />
      {!q && (
        <>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: s(2) }}>
            {([[tr("launch.askAI"), "auto-awesome", "/chat"], [tr("launch.scan"), "qr-code-scanner", "/scan"], [tr("nav.create"), "add", "/create"], [tr("launch.discover"), "apps", "/discover"]] as const).filter(([, , to]) => !hiddenRoute(to)).map(([label, icon, to]) => (
              <Btn key={to} small icon={icon} label={label} onPress={() => router.push(to)} />
            ))}
          </View>
          {h.recent.length > 0 && (
            <Section bare title={tr("launch.recent")}>
              {h.recent.slice(0, 6).map((a) => <AppRow key={a.utopia.id} a={a} h={h} right={ago(h, a)} />)}
            </Section>
          )}
          <Section bare title={tr("launch.all")}>
            <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
              {h.shelves.map((f) => <FolderTile key={f.id} f={f} h={h} w={70} size={48} />)}
              {h.loose.map((a) => <AppTile key={a.utopia.id} a={a} h={h} w={70} size={48} />)}
            </View>
          </Section>
        </>
      )}
    </ScrollView>
  );
}

/** Home: one of three layouts (Settings → Home screen). Long-press (or right-click) any app for its menu: Pin, Move to a folder, Share, Remove. */
export default function Home() {
  const h = useHome(), [style, setStyle] = useState(homeStyle());
  useFocusEffect(useCallback(() => setStyle(homeStyle()), []));
  const Layout = { springboard: Springboard, index: IndexPage, command: Command }[style] ?? Springboard;
  const one = soloLive(library.get), back = one ? library.get(one) : null; // shown as one app, opened from its menu: the way back
  const bg = homeBackground(); // your wallpaper: a colour or an image behind every layout
  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1 }}>
      {bg?.image ? <Image source={{ uri: bg.image }} accessibilityIgnoresInvertColors style={StyleSheet.absoluteFill} contentFit="cover" />
        : bg?.color ? <View style={[StyleSheet.absoluteFill, { backgroundColor: bg.color }]} /> : null}
      <Stack.Screen options={{ headerShown: false, title: tw("Utopia") }} />
      {back && <View style={{ alignItems: "center", paddingTop: s(2) }}><Btn small icon="arrow-back" label={tw("Back to {name}", { name: back.name })} onPress={() => (router.canDismiss() ? router.dismissAll() : router.replace(`/app/${one}`))} /></View>}
      <Layout h={h} />
      {h.menu.node}
    </SafeAreaView>
  );
}
