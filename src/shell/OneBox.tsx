import { router, usePathname } from "expo-router";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import { glyph } from "../renderer/kit";
import { theme } from "../renderer/theme";
import { Banner, Field, Icon, Row } from "../renderer/ui";
import { catalog } from "../utopia/bundled";
import { hiddenRoute } from "../utopia/bundle";
import { library } from "../utopia/device";
import { find as findData, installed } from "../utopia/home";
import { shownApps } from "../utopia/modes";
import { boxHits, type Hit } from "../utopia/onebox";
import type { UtopiaPackage } from "../utopia/package";
import { AppIcon } from "./AppIcon";
import { openCode } from "./incoming";
import { howToFix } from "./failure";
import { FolderIcon, shelve, type Shelf } from "./Folders";
import { t as tr } from "./strings";
import { localize, w as tw } from "./strings/localize";

const { color: c, size: t, space: s } = theme;
const small = { color: c.muted, fontSize: t.sm } as const;
const go = (id: string) => router.push({ pathname: "/app/[id]", params: { id } });
/** Hand the line to Ask Utopia (`/chat?q=`) or to Create (`/create?d=`); the routes stay for links, voice and Shortcuts. */
const ask = (q: string) => router.push(q.trim() ? { pathname: "/chat", params: { q: q.trim() } } : "/chat");
const create = (q: string) => router.push(q.trim() ? { pathname: "/create", params: { d: q.trim() } } : "/create");
const SUGGEST = [["auto-awesome", "launch.askAI", "/chat"], ["add", "nav.create", "/create"], ["apps", "launch.discover", "/discover"], ["qr-code-scanner", "launch.scan", "/scan"]] as const;

/** The one box: type to open an app, get one, find something inside your apps, ask Utopia or make an app. ↑ ↓ choose, Enter takes the highlighted row (the first, to start), Esc clears and then closes. */
export function OneBox({ q, setQ, onClose, onFolder, autoFocus = !!onClose }: { q: string; setQ: (s: string) => void; onClose?: () => void; onFolder?: (f: Shelf) => void; autoFocus?: boolean }) {
  const [all, setAll] = useState<UtopiaPackage[]>([]), [failed, setFailed] = useState({ q: "", msg: "" }), [sel, setSel] = useState(0), [dq, setDq] = useState(q);
  const path = usePathname(), apps = useMemo(() => shownApps(installed()).map((a) => localize(a)), []);
  useEffect(() => void catalog().then(setAll), []);
  useEffect(() => { const id = setTimeout(() => setDq(q), 150); return () => clearTimeout(id); }, [q]); // data search follows typing a moment later; names are instant
  const data = useMemo(() => (dq.trim() ? findData(dq, apps).hits : []), [dq, apps]);
  const canAsk = !hiddenRoute("/chat"), canMake = !hiddenRoute("/create"), line = q.trim();
  const store = useMemo(() => all.filter((p) => !library.get(p.utopia.id)), [all]);
  const hits: Hit[] = line
    ? boxHits(line, { apps, store, data: dq.trim() === line ? data : [], folders: onFolder ? shelve(apps).shelves : [], ask: canAsk, create: canMake })
    : [...apps.filter((a) => library.usage()[a.utopia.id]).sort((a, b) => library.usage()[b.utopia.id].at - library.usage()[a.utopia.id].at).slice(0, 5).map((app) => ({ kind: "app", app }) as Hit),
       ...SUGGEST.filter(([, , to]) => !hiddenRoute(to)).map(([icon, key, to]) => ({ kind: "go", to, icon, label: tr(key) }) as Hit)];
  const at = Math.min(sel, hits.length - 1);
  const run = async (h: Hit | undefined) => {
    if (!h) return;
    try {
      if (h.kind === "app") go(h.app.utopia.id);
      else if (h.kind === "folder") onFolder?.(h.folder);
      else if (h.kind === "get") { library.install(await library.fetchApp(h.app)); go(h.app.utopia.id); }
      else if (h.kind === "data") go(h.hit.app.utopia.id);
      else if (h.kind === "ask") ask(line);
      else if (h.kind === "create") create(line);
      else if (h.kind === "code") { await openCode(line); onClose?.(); }
      else router.push(h.to as never);
    } catch (e) {
      setFailed({ q, msg: howToFix(e) }); // a download that doesn't match its listing, a refused publisher, no network
    }
  };
  const key = (e: { nativeEvent: { key: string }; preventDefault?: () => void }) => {
    const k = e.nativeEvent.key, move = (d: number) => (e.preventDefault?.(), setSel((at + d + hits.length) % Math.max(1, hits.length)));
    if (k === "ArrowDown") move(1);
    else if (k === "ArrowUp") move(-1);
    else if (k === "Escape") (e.preventDefault?.(), q ? setQ("") : onClose ? onClose() : path === "/find" && (router.canGoBack() ? router.back() : router.replace("/"))); // a text field swallows Esc before keys.web.ts sees it, so the ⌘K page leaves here
  };
  const row = (h: Hit, i: number): ReactNode => {
    const on = i === at, p = { on, onPress: () => void run(h) };
    if (h.kind === "app" || h.kind === "get") return <Row {...p} left={<AppIcon app={h.app} size={36} />} title={h.app.name} sub={<Text numberOfLines={1} style={small}>{h.app.description}</Text>} right={<Text style={{ color: h.kind === "get" ? c.accent : c.muted, fontSize: t.md, fontWeight: "600" }}>{tr(h.kind === "get" ? "launch.get" : "launch.open")}</Text>} />;
    if (h.kind === "folder") return <Row {...p} accessibilityLabel={tw("Folder {name}", { name: h.folder.name })} left={<FolderIcon f={h.folder} size={36} />} title={h.folder.name} sub={<Text numberOfLines={1} style={small}>{tw("Folder")} · {h.folder.list.length === 1 ? tw("1 app") : tw("{n} apps", { n: h.folder.list.length })}</Text>} right={<Text style={{ color: c.muted, fontSize: t.md, fontWeight: "600" }}>{tr("launch.open")}</Text>} />;
    if (h.kind === "data") return <Row {...p} accessibilityLabel={tw("{text} in {app}", { text: h.hit.text, app: h.hit.app.name })} left={<AppIcon app={h.hit.app} size={36} />} title={h.hit.text} sub={<Text numberOfLines={1} style={small}>{h.hit.app.name}</Text>} />;
    if (h.kind === "code") {
      const [icon, title, sub] = h.code === "share" ? ["group-add", tw("Join this shared app"), tw("You start as a viewer until the owner adds you.")] : h.code === "sync" ? ["sync", tw("Pair this device for sync"), tw("Your apps and data will sync with that device.")] : h.code === "live" ? ["sports-esports", tw("Join this live game"), tw("This device becomes a controller once the host lets you in.")] : ["download", tw("Open this app"), tw("You see what it is before anything is installed.")];
      return <Row {...p} left={<Icon size={36}>{glyph(icon, 20, c.accent)}</Icon>} title={title} sub={<Text style={small}>{sub}</Text>} />;
    }
    if (h.kind === "go") return <Row {...p} left={<Icon size={36}>{glyph(h.icon, 20, c.accent)}</Icon>} title={h.label} />;
    return h.kind === "ask"
      ? <Row {...p} left={<Icon size={36}>{glyph("auto-awesome", 20, c.accent)}</Icon>} title={tr("launch.askQ", { q: line })} sub={<Text style={small}>{tr("launch.askSub")}</Text>} />
      : <Row {...p} left={<Icon size={36}>{glyph("add", 20, c.accent)}</Icon>} title={tr("launch.createQ", { q: line })} sub={<Text style={small}>{tr("launch.createSub")}</Text>} />;
  };
  const head = (h: Hit) => (h.kind === "app" || h.kind === "folder" ? (line ? tr("launch.apps") : tr("launch.recent")) : h.kind === "get" ? tr("launch.getGroup") : h.kind === "data" ? tr("launch.inApps") : h.kind === "go" ? tr("launch.suggest") : "");
  return (
    <View style={{ gap: s(2) }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: s(3) }}>
        <View style={{ flex: 1 }}><Field value={q} onChangeText={(x) => (setQ(x), setSel(0))} autoFocus={autoFocus} placeholder={tr("launch.box")} accessibilityLabel={tr("launch.box")} returnKeyType="go" autoCapitalize="none" autoCorrect={false} onKeyPress={key as never} onSubmitEditing={() => void run(hits[at])} /></View>
        {onClose && <Pressable onPress={onClose} hitSlop={s(2)}><Text style={{ color: c.accent, fontSize: t.md, fontWeight: "600" }}>{tr("common.cancel")}</Text></Pressable>}
      </View>
      {failed.msg && failed.q === q ? <Banner>{failed.msg}</Banner> : null}
      {hits.map((h, i) => {
        const g = head(h);
        return (
          <View key={i}>
            {g && g !== head(hits[i - 1] ?? { kind: "ask" }) ? <Text style={[small, { fontWeight: "700", paddingTop: s(2), paddingBottom: s(1), paddingHorizontal: s(2) }]}>{g}</Text> : null}
            {row(h, i)}
          </View>
        );
      })}
    </View>
  );
}
