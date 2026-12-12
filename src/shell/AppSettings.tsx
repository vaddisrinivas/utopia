// An app's settings page, /app/<id>/settings (ADR 0029): everything about one app in one place. Sections, in order: its own options (`utopia.settings`),
// People, Permissions, Notifications & background, Data, About, Remove. A section with nothing in it is left out. It never changes a shell setting:
// where one matters (sync of the whole library) it says so and links to that page.
import { Stack, router, useLocalSearchParams } from "expo-router";
import { useEffect, useReducer, useRef, useState, type ComponentRef, type ReactNode } from "react";
import { ScrollView, Switch, Text, View } from "react-native";
import { runHeadless } from "../../packages/runner/headless";
import { scheduleText, whileOpen } from "../../packages/runner/schedule";
import { glyph } from "../renderer/kit";
import { theme } from "../renderer/theme";
import { Btn, Card, Empty, Field, H, Muted, page, Row, Sheet, toast } from "../renderer/ui";
import { hidden } from "../utopia/bundle";
import { allowApp, appPrivacy, appsFor, connCalls, forgetCalls } from "../utopia/connectors";
import { library } from "../utopia/device";
import { callable, linksOn, setLinks } from "../utopia/runlink";
import { choices, optionValue, setOption } from "../utopia/appsettings";
import { links, nameOf, perms, switchable, usedThisWeek } from "../utopia/perms";
import { optionsOf, schedules, type SettingField, type UtopiaPackage } from "../utopia/package";
import { STATE } from "./sys/sync";
import { Ways, useWays } from "./Ways";
import { failuresOf, unhealthy } from "../utopia/log";
import { CsvSheet } from "./CsvSheet";
import { LockedApp, useShut } from "./LockedApp";
import { AboutCard } from "./AboutCard";
import { AppIcon } from "./AppIcon";
import { People } from "./People";
import { asked, publisher } from "./Consent";
import { lang, t, track } from "./strings";
import { forget, localize, nm, translateApp, translations, w } from "./strings/localize";
import { listen, removeApp, resetData, tell } from "./undo";

const { color: c, size: ts, space: sp } = theme;
const SECTIONS = ["options", "people", "permissions", "background", "data", "about", "remove"] as const;
type Section = (typeof SECTIONS)[number];
type R = { title: string; sub?: ReactNode; right?: ReactNode; onPress?: () => void; left?: ReactNode; key?: string };

/** A heading over a card of rows, like Settings; the rows are lined up with a divider between them. */
function Group({ id, title, rows, at, children }: { id: Section; title: string; rows?: R[]; at: (id: Section, y: number) => void; children?: ReactNode }) {
  return (
    <View style={{ gap: sp(2) }} testID={`section-${id}`} onLayout={(e) => at(id, e.nativeEvent.layout.y)}>
      <Text accessibilityRole="header" style={{ color: c.muted, fontSize: ts.sm, fontWeight: "700", letterSpacing: track(0.5), textTransform: "uppercase", marginTop: sp(2) }}>{title}</Text>
      <Card>
        {rows?.map((r, i) => <Row key={r.key ?? r.title} {...r} line={i < rows.length - 1 || !!children} />)}
        {children}
      </Card>
    </View>
  );
}
const On = ({ on, set, label, id }: { on: boolean; set: (v: boolean) => void; label: string; id: string }) => <Switch testID={id} value={on} onValueChange={set} accessibilityLabel={label} trackColor={{ true: c.accent, false: c.border }} thumbColor={c.white} />;
const go = (to: string) => () => router.push(to as never);
const chev = glyph("chevron-right", 20, c.muted);
const time = (at: number) => new Date(at).toLocaleString();

/** One declared option: a switch, a choice, or a field that keeps its value when you leave it. */
function Option({ pkg, id, f }: { pkg: UtopiaPackage; id: string; f: SettingField }) {
  const now = optionValue(pkg, id, f), [text, setText] = useState(String(now ?? "")), [bad, setBad] = useState(false);
  const save = (v: unknown) => { if (!setOption(pkg, id, f, v)) return setBad(true); setBad(false); tell(); if (f.run) void runHeadless(id, f.run).then((r) => r.ok || toast(r.text)); };
  useEffect(() => setText(String(now ?? "")), [now]); // eslint-disable-line react-hooks/set-state-in-effect -- the app (or a sync) changed it
  const hint = [f.hint, f.type === "number" && f.min !== undefined && f.max !== undefined ? `${f.min}–${f.max}${f.unit ? ` ${f.unit}` : ""}` : f.unit].filter(Boolean).join(" · ");
  const label = f.label, sub = bad ? w("That isn't a value this option takes.") : hint || undefined;
  if (f.type === "switch") return <Row title={label} sub={sub} right={<On id={`opt-${f.path}`} on={now === true} set={save} label={label} />} />;
  if (f.type === "choice")
    return (
      <Row title={label} sub={<View style={{ flexDirection: "row", flexWrap: "wrap", gap: sp(2), marginTop: sp(1) }}>
        {choices(f).map((o) => <Btn key={o.value} small label={o.label} kind={now === o.value ? "primary" : "ghost"} onPress={() => save(o.value)} />)}
        {sub ? <Muted>{sub}</Muted> : null}
      </View>} />
    );
  return (
    <Row title={label} sub={sub} right={
      <View style={{ width: 132 }}>
        <Field testID={`opt-${f.path}`} value={text} onChangeText={setText} onBlur={() => save(text)} onEndEditing={() => save(text)} onSubmitEditing={() => save(text)} accessibilityLabel={label} placeholder={f.type === "time" ? "07:30" : undefined}
          keyboardType={f.type === "number" ? "numeric" : "default"} style={{ paddingVertical: sp(2), paddingHorizontal: sp(3), fontSize: ts.md }} />
      </View>} />
  );
}

/** What gets confirmed first: Reset data and Remove. */
function Confirm({ what, pkg, onClose }: { what: "reset" | "remove" | null; pkg: UtopiaPackage; onClose: () => void }) {
  const name = nm(pkg), id = pkg.utopia.id, rm = what === "remove";
  return (
    <Sheet open={!!what} onClose={onClose} panel>
      <H>{rm ? w("Remove {name}?", { name }) : w("Reset {name}?", { name })}</H>
      <Muted>{rm ? w("The app and its data leave this device.") : w("Everything you added goes and it starts as new. History keeps a copy.")}</Muted>
      <Row>
        <Btn label={rm ? w("Remove") : w("Reset data")} kind="danger" onPress={() => {
          onClose();
          if (rm) { toast(w("Removed {name}", { name }), removeApp(id)); router.canGoBack() ? router.back() : router.replace("/"); }
          else toast(w("Reset {name}", { name }), resetData(id)); // kept: Reset data keeps a copy in History first, and its Undo puts it back
        }} />
        <Btn label={t("common.cancel")} kind="ghost" onPress={onClose} />
      </Row>
    </Sheet>
  );
}

export function AppSettings({ id }: { id: string }) {
  const { section } = useLocalSearchParams<{ section?: string }>();
  const [, redraw] = useReducer((n: number) => n + 1, 0), [csv, setCsv] = useState<"export" | "import" | null>(null), [ways, setWays] = useState(false), [ask, setAsk] = useState<"reset" | "remove" | null>(null);
  const pkg = library.get(id), shut = useShut(id), others = useWays(id), ys = useRef<Partial<Record<Section, number>>>({}), sv = useRef<ComponentRef<typeof ScrollView>>(null);
  useEffect(() => listen(redraw), []);
  useEffect(() => library.onSynced(redraw), []);
  const at = (s: Section, y: number) => { ys.current[s] = y; if (s === section && sv.current) sv.current.scrollTo({ y: y - sp(2), animated: false }); };
  if (!pkg) return <Empty icon="error-outline" title={w("App not found.")} />;
  const name = nm(pkg), mine = localize(pkg), u = pkg.utopia;
  const head = <Stack.Screen options={{ title: w("{name} settings", { name }) }} />;
  if (shut) return <View style={{ flex: 1 }}>{head}<LockedApp id={id} pkg={pkg} /></View>;

  const fields = optionsOf(mine);
  const ask_ = asked(pkg), granted = library.granted(id), gated = switchable(u.permissions ?? []);
  const week = perms.week(id), calls = appPrivacy(id, week, connCalls(), null).calls.slice(0, 8), accounts = [...new Set(calls.map((x) => x.account))];
  const readers = library.all().filter((a) => a.utopia.id !== id && (u.shares ?? []).some((k) => (a.utopia.uses ?? []).includes(`${id}/${k}`)));
  const used = usedThisWeek(id), opens = library.opensIn(id, 7);
  const perm: R[] = [
    ...(ask_.length ? [{ title: granted ? w("Allowed to use everything it asks for") : w("Not allowed yet"), sub: ask_.map((l) => `• ${l}`).join("\n") + (granted ? "" : `\n${w("It asks when you open it.")}`), right: <On id="perm-approval" on={granted} set={(v) => (v ? library.grant(id) : library.revoke(id), redraw())} label={w("Allowed to use everything it asks for")} /> }] : []),
    ...gated.map((p) => ({ key: p, title: w("{name} can use {p2}", { name, p2: nameOf(p) }), sub: week[p] ? w("Used {n} times this week", { n: week[p] }) : undefined, right: <On id={`perm-${p}`} on={!perms.isDenied(id, p)} set={(v) => (perms.allow(id, p, v), redraw())} label={w("{name} can use {p2}", { name, p2: nameOf(p) })} /> })),
    ...(u.uses ?? []).map((x) => { const [src, key] = x.split("/"); return { key: x, title: w("Reads {app} › {key}", { app: nm(library.get(src), src), key }), sub: w("another app's data"), right: <On id={`read-${x}`} on={!links.isOff(id, x)} set={(v) => (links.set(id, x, v), redraw())} label={w("{name} reads {from} {key}", { name, from: nm(library.get(src), src), key })} /> }; }),
    ...readers.map((a) => ({ key: `by-${a.utopia.id}`, title: w("{name} may read this app's data", { name: nm(a) }), sub: w("Change it in {name}'s settings", { name: nm(a) }), right: chev, onPress: go(`/app/${a.utopia.id}/settings?section=permissions`) })),
    { title: w("Workflows can use {name}", { name }), sub: w("Rules in Workflows may read its new items and add items to it"), right: <On id="perm-flows" on={library.flows(id)} set={(v) => (library.setFlows(id, v), redraw())} label={w("Workflows can use {name}", { name })} /> },
    ...(callable([pkg]).length ? [{ title: w("Links can run {name}'s actions", { name }), sub: w("A link may run its actions without opening it"), right: <On id="perm-links" on={linksOn(id)} set={(v) => (setLinks(id, v), redraw())} label={w("Links can run {name}'s actions", { name })} /> }] : []),
    ...accounts.map((key) => ({ key: `acct-${key}`, title: w("{name} can use {key}", { name, key }), sub: w("An outside account it called this week"), right: <On id={`acct-${key}`} on={appsFor(key).includes(id)} set={(v) => (allowApp(key, id, v), redraw())} label={w("{name} can use {key}", { name, key })} /> })),
    ...calls.map((x, i) => ({ key: `call-${i}`, title: `${x.account} · ${x.op}`, sub: `${x.ok ? "ok" : "failed"} · ${time(x.at)}` })),
    ...(calls.length ? [{ key: "clear", title: w("Clear call log"), right: glyph("delete-outline", 20, c.muted), onPress: () => (forgetCalls(id), toast(w("Call log cleared")), redraw()) }] : []),
    ...(used || opens.opens ? [{ title: w("This week"), sub: [used, opens.opens ? w("Opened {n} times on {d} days", { n: opens.opens, d: opens.days }) : ""].filter(Boolean).join(" · ") }] : []),
  ];
  const timed = schedules(pkg), back: R[] = [
    ...timed.map((s, i) => ({ key: `run-${i}`, title: scheduleText(s) })),
    ...(timed.length ? [{ title: whileOpen() }] : []),
    ...((u.permissions ?? []).includes("notify") ? [{ title: w("Reminders"), sub: w("They reach your inbox when they come due"), right: chev, onPress: go("/inbox") }] : []),
  ];
  const st = library.dataState(id), open = library.conflicts().filter((x) => !x.done && x.app === id).length;
  const data: R[] = [
    { title: w("Sync"), sub: `${STATE[st.state].label()}${st.pending ? ` · ${st.pending}` : ""}${st.state === "device" ? ` · ${w("Sync is a setting for your whole library: Settings → Sync")}` : ""}`, right: chev, onPress: go("/settings/sync") },
    ...(open ? [{ title: w("Conflicts ({n})", { n: open }), sub: w("Two versions of the same thing"), right: chev, onPress: go(`/conflicts?app=${id}`) }] : []),
    { title: w("Export a list as CSV"), right: glyph("file-download", 20, c.muted), onPress: () => setCsv("export") },
    { title: w("Import CSV"), right: glyph("file-upload", 20, c.muted), onPress: () => setCsv("import") },
    { title: w("History"), sub: w("Earlier versions of the app and its data"), right: chev, onPress: go(`/history?id=${id}`) },
    { title: w("Reset data"), sub: w("Starts as new. History keeps a copy."), right: glyph("restart-alt", 20, c.danger), onPress: () => setAsk("reset") },
  ];
  const by = publisher(pkg), tr = Object.keys(translations(id)).length;
  const translate = async () => {
    const ai = library.ai();
    if (!ai) return toast(t("translate.noAI"));
    toast(t("translate.busy", { app: name }));
    try { toast(t("translate.done", { app: name, n: await translateApp(ai, pkg) })); tell(); } catch (e) { toast(t("translate.failed", { app: name, msg: (e as Error).message })); }
  };
  const about: R[] = [
    { title: w("Publisher"), sub: by.text, left: glyph(by.ok ? "verified-user" : "gpp-maybe", 20, c.muted) },
    { title: w("Update"), sub: w("New versions arrive from Discover; one that asks for more waits for you"), right: chev, onPress: go("/discover") },
    ...(lang() === "en" ? [] : [{ title: t("translate.this"), right: glyph("translate", 20, c.muted), onPress: () => void translate() }]),
    ...(tr ? [{ title: t("translate.original"), right: glyph("undo", 20, c.muted), onPress: () => (forget(id), tell()) }] : []),
    ...(others.length ? [{ title: w("Other ways to use this"), right: chev, onPress: () => setWays(true) }] : []),
    ...(hidden("create") ? [] : [{ title: w("Remix with AI"), right: chev, onPress: go(`/create?base=${id}`) }]),
    ...(unhealthy(id) ? [{ title: w("Keeps failing: repair with AI"), right: chev, onPress: () => router.push({ pathname: "/create", params: { base: id, fix: [...new Set(failuresOf(id).map((e) => e.msg))].join("\n") } } as never) }] : []),
  ];
  return (
    <View style={{ flex: 1 }}>
      {head}
      <Ways id={id} open={ways} onClose={() => setWays(false)} />
      <CsvSheet pkg={pkg} id={id} mode={csv} onClose={() => setCsv(null)} onChanged={tell} />
      <Confirm what={ask} pkg={pkg} onClose={() => setAsk(null)} />
      <ScrollView ref={sv} contentContainerStyle={[page, { paddingBottom: theme.space(20) }]} keyboardShouldPersistTaps="handled">
        <View style={{ flexDirection: "row", alignItems: "center", gap: sp(3) }}>
          <AppIcon app={pkg} size={56} />
          <View style={{ flex: 1, gap: sp(1) }}><H>{name}</H>{pkg.description ? <Muted>{w(pkg.description)}</Muted> : null}</View>
        </View>
        {fields.length ? <Group id="options" title={w("Options")} at={at}>{fields.map((f) => <Option key={f.path} pkg={mine} id={id} f={f} />)}</Group> : null}
        <Group id="people" title={w("People")} at={at}><People pkg={pkg} id={id} onChange={() => (redraw(), tell())} /></Group>
        <Group id="permissions" title={w("Permissions")} rows={perm} at={at} />
        {back.length ? <Group id="background" title={w("Notifications & background")} rows={back} at={at} /> : null}
        <Group id="data" title={w("Data")} rows={data} at={at} />
        <Group id="about" title={w("About")} rows={about} at={at}><AboutCard pkg={pkg} /></Group>
        <Group id="remove" title={w("Remove")} at={at}><Btn label={w("Remove {name}", { name })} kind="danger" onPress={() => setAsk("remove")} /></Group>
      </ScrollView>
    </View>
  );
}
