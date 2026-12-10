import { Stack, router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FlatList, Text, View, useWindowDimensions, type ScrollViewInstance } from "react-native";
import { theme } from "../renderer/theme";
import { Banner, Btn, Empty, Field, Icon, page, Row, Section, toast } from "../renderer/ui";
import { catalog as builtin } from "../utopia/bundled";
import { take } from "../shell/incoming";
import { details } from "../shell/discover/fetch";
import { getPack, packs, told } from "../shell/discover/packs";
import { AppCard, Chip, PackCard, Strip } from "../shell/discover/parts";
import { AppSheet, PackSheet } from "../shell/discover/sheet";
import { chips, fresh, rank, search } from "../shell/discover/rank";
import { fromLink, library, pickPackage, type Listing } from "../utopia/device";
import type { Pack } from "../utopia/pack";
import { rev } from "../utopia/sign";

const { color: c, size: t, space: s } = theme;
const WRAP = 600; // from here up the chips and the shelf wrap; narrower, they scroll sideways
const firstLine = (e: unknown) => (e as Error).message.split("\n")[0];
/** Installed apps by revision, read once per visit: each row's Get, Open or Update is then a lookup, not a storage read. */
const installed = () => new Map(library.all().map((p) => [p.utopia.id, rev(p)]));

/** Every app you can get: the built-in catalog plus your app sources, best first. A source's newer copy of an installed app is an update. */
export default function Discover() {
  const [q, setQ] = useState(String(useLocalSearchParams<{ q?: string }>().q ?? ""));
  const [cat, setCat] = useState("All");
  const [shipped, setShipped] = useState<Listing[]>([]);
  const [about, setAbout] = useState<Listing | null>(null); // the sheet for an app you don't have yet
  const [bundles, setBundles] = useState<Pack[]>([]), [pack, setPack] = useState<Pack | null>(null);
  const [link, setLink] = useState<string | null>(null);
  const [fail, setFail] = useState<{ at: string; msg: string } | null>(null); // a Banner where it failed: "file", "link", "packs", "shelf" or "app:<id>"
  const [mine, setMine] = useState(installed);
  const [w, setW] = useState(0), wrap = useWindowDimensions().width >= WRAP, strip = useRef<ScrollViewInstance>(null);
  useEffect(() => void builtin().then(setShipped), []);
  useEffect(() => void packs().then(setBundles), []);
  useFocusEffect(useCallback(() => setMine(installed()), [])); // back from an app you just got: its row says Open
  const all = useMemo(() => rank([...new Map([...shipped, ...library.repo()].map((p) => [p.utopia.id, p])).values()]), [shipped]);
  const matched = useMemo(() => search(all, q), [all, q]);
  const found = useMemo(() => (cat === "All" ? matched : matched.filter((e) => e.cat === cat)), [matched, cat]);
  const shelf = useMemo(() => (q.trim() ? [] : fresh(found, wrap ? 8 : 12)), [found, q, wrap]);
  const extra = useMemo(() => ({ mine, fail }), [mine, fail]);
  const label = (p: Listing) => { const have = mine.get(p.utopia.id); return have === undefined ? "Get" : have === rev(p) ? "Open" : "Update"; };
  const banner = (at: string) => (fail?.at === at ? <Banner>{fail.msg}</Banner> : null);
  const type = (v: string) => { // a new search looks in every category: back to All, and All back in view
    if (!q.trim() && v.trim()) {
      setCat("All");
      strip.current?.scrollTo({ x: 0, animated: false });
    }
    setQ(v);
  };
  const pick = (p: Listing, at: string) => (label(p) === "Get" ? setAbout(p) : void open(p, at)); // one you have opens at once; one you don't shows its sheet first
  const open = async (p: Listing, at: string) => {
    setFail(null);
    try {
      if (label(p) !== "Open") library.install(await details(p));
      router.push({ pathname: "/app/[id]", params: { id: p.utopia.id } });
    } catch (e) {
      setFail({ at, msg: `Couldn't get ${p.name}: ${firstLine(e)}` });
    }
  };
  const listings = useMemo(() => all.map((e) => e.p), [all]);
  const getIt = async (k: Pack) => {
    setFail(null);
    toast(`Getting ${k.name}…`);
    try {
      const { done, problem } = told(await getPack(k, listings));
      setMine(installed());
      toast(done ?? "");
      if (problem) setFail({ at: "packs", msg: problem });
    } catch (e) {
      toast("");
      setFail({ at: "packs", msg: `Couldn't get ${k.name}: ${firstLine(e)}` });
    }
  };
  const file = async () => {
    setFail(null);
    try {
      const p = await pickPackage();
      if (p) take({ pkg: p }); // a file can be another app under an id you have: asked on /open
    } catch (e) {
      setFail({ at: "file", msg: firstLine(e) });
    }
  };
  const paste = () => {
    setFail(null);
    try {
      take(fromLink(link ?? ""));
    } catch (e) {
      setFail({ at: "link", msg: /^This link|signed|publisher/.test((e as Error).message) ? (e as Error).message : "That link isn't a Utopia app" });
    }
  };
  const n = found.length, card = wrap ? Math.max(120, Math.floor((w - 3 * s(2)) / 4)) : 156; // four to a row on wide screens
  const heading = q.trim() ? `${n} ${n === 1 ? "match" : "matches"}${cat === "All" ? "" : ` in ${cat}`}` : `${cat === "All" ? "All apps" : cat} · ${n}`;

  return (
    <>
      <Stack.Screen options={{ title: `Discover · ${all.length}` }} />
      <AppSheet p={about} onGet={(p) => void open(p, `app:${p.utopia.id}`)} onClose={() => setAbout(null)} />
      <PackSheet k={pack} listings={listings} onGet={(k) => void getIt(k)} onClose={() => setPack(null)} />
      <FlatList
        data={found}
        extraData={extra}
        keyExtractor={(e) => e.p.utopia.id}
        contentContainerStyle={[page, { paddingBottom: 60 }]}
        keyboardShouldPersistTaps="handled"
        initialNumToRender={12}
        windowSize={9}
        ListHeaderComponent={
          <View style={{ gap: s(3) }} onLayout={(e) => setW(e.nativeEvent.layout.width)}>
            <Field value={q} onChangeText={type} placeholder="Search apps" autoFocus={!!q} />
            <View style={{ flexDirection: "row", gap: s(2), flexWrap: "wrap" }}>{/* small: all three fit one row on a phone */}
              <Btn small icon="folder-open" label="Open file" kind="ghost" onPress={file} />
              <Btn small icon="link" label="Paste link" kind="ghost" onPress={() => setLink(link === null ? "" : null)} />
              <Btn small icon="qr-code-scanner" label="Scan" kind="ghost" onPress={() => router.push("/scan")} />
            </View>
            {banner("file")}
            {link !== null && (
              <Row>
                <Field style={{ flex: 1 }} value={link} onChangeText={(v) => (setLink(v), fail?.at === "link" && setFail(null))} autoFocus placeholder="https://…/open#…" onSubmitEditing={paste} />
                <Btn label="Open" kind="primary" onPress={paste} />
              </Row>
            )}
            {banner("link")}
            <View role="radiogroup" accessibilityLabel="Categories">
              <Strip wrap={wrap} ref={strip}>
                {chips(matched).map(([k, count]) => <Chip key={k} label={k} count={count} on={cat === k} onPress={() => setCat(k)} />)}
              </Strip>
            </View>
            {!q.trim() && bundles.length > 0 && (
              <Section bare title="Packs">
                <Strip wrap={wrap}>
                  {bundles.map((k) => <PackCard key={k.id} k={k} width={card} onPress={() => setPack(k)} />)}
                </Strip>
              </Section>
            )}
            {banner("packs")}
            {shelf.length > 0 && (
              <Section bare title="New and updated">
                <Strip wrap={wrap}>
                  {shelf.map(({ p }) => <AppCard key={p.utopia.id} p={p} label={label(p)} width={card} onPress={() => pick(p, "shelf")} />)}
                </Strip>
              </Section>
            )}
            {banner("shelf")}
            {n > 0 && <Section bare title={heading}>{null}</Section>}
          </View>
        }
        ListEmptyComponent={<Empty note={shipped.length ? "No apps match." : "Loading…"} />}
        renderItem={({ item: { p } }) => {
          const l = label(p);
          return (
            <>
              <Row onPress={() => pick(p, `app:${p.utopia.id}`)} accessibilityLabel={`${p.name}: ${l}`} left={<Icon icon={p.utopia.icon} color={p.utopia.color} size={44} />} title={p.name} sub={p.description}
                right={<Text style={{ color: l === "Open" ? c.muted : c.accent, fontSize: t.md, fontWeight: "600" }}>{l}</Text>} />
              {banner(`app:${p.utopia.id}`)}
            </>
          );
        }}
      />
    </>
  );
}
