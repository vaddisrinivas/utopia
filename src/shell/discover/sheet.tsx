import { useEffect, useState } from "react";
import { ScrollView, Text, View, useWindowDimensions } from "react-native";
import { theme } from "../../renderer/theme";
import { Banner, Btn, H, Icon, Muted, Sheet } from "../../renderer/ui";
import { library, type Listing } from "../../utopia/device";
import { connectorAsks, schedules, type UtopiaPackage } from "../../utopia/package";
import { scheduleText, WHILE_OPEN } from "../../utopia/schedule";
import type { Pack } from "../../utopia/pack";
import { WHY } from "../../utopia/why";
import { links, signedBy } from "./about";
import { details, indexPublisher } from "./fetch";
import { folderFor, ruleText, WORKFLOWS } from "./packs";

const { color: c, size: t, space: s } = theme;
const Head = ({ children }: { children: string }) => <Text style={{ color: c.text, fontSize: t.md, fontWeight: "600" }}>{children}</Text>;

/** An app you don't have, before you get it: what it is and asks for. The index entry shows at once; hosts and links come with the full file. */
export function AppSheet({ p, onGet, onClose }: { p: Listing | null; onGet: (p: Listing) => void; onClose: () => void }) {
  const tall = useWindowDimensions().height * 0.7;
  return (
    <Sheet open={!!p} onClose={onClose} panel>
      {p && <Body key={p.utopia.id} p={p} tall={tall} onGet={() => (onClose(), onGet(p))} onClose={onClose} />}
    </Sheet>
  );
}

function Body({ p, tall, onGet, onClose }: { p: Listing; tall: number; onGet: () => void; onClose: () => void }) {
  const [file, setFile] = useState<UtopiaPackage | null>(null), [bad, setBad] = useState(false), [pub, setPub] = useState("");
  useEffect(() => {
    let live = true;
    details(p).then((f) => live && setFile(f), () => live && setBad(true));
    void indexPublisher().then((x) => live && setPub(x));
    return () => void (live = false);
  }, [p]);
  const u = (file ?? p).utopia, key = (file && signedBy(file)) || signedBy(p) || pub, lk = file ? links(file, library.all()) : null, runs = schedules(file ?? p);
  return (
    <>
      <ScrollView style={{ maxHeight: tall }} contentContainerStyle={{ gap: s(3) }}>
        <View style={{ flexDirection: "row", gap: s(3), alignItems: "center" }}>
          <Icon icon={u.icon} color={u.color} size={56} />
          <View style={{ flex: 1 }}>
            <H>{p.name}</H>
            {u.category ? <Muted>{u.category}</Muted> : null}
          </View>
        </View>
        <Muted>{p.description}</Muted>
        <Head>It would like</Head>
        {(u.permissions ?? []).length ? u.permissions!.map((x) => <Muted key={x}>• {WHY[x] ?? x}</Muted>) : <Muted>Nothing: it only uses what you type into it.</Muted>}
        {file ? (file.utopia.hosts?.length ? <Muted>• Load content from {file.utopia.hosts.join(", ")}</Muted> : null) : bad ? null : <Muted>Checking its web hosts and links…</Muted>}
        {file ? connectorAsks(file.utopia).map((c) => <Muted key={c}>• Use your {c} account (you connect it in Settings → Connections)</Muted>) : null}
        {runs.length ? <><Head>Runs on its own</Head>{runs.map((x, i) => <Muted key={i}>• {scheduleText(x)}</Muted>)}<Muted>{WHILE_OPEN}</Muted></> : null}
        {lk && (
          <>
            <Head>Links to your apps</Head>
            {lk.reads.length ? <Muted>{`Reads: ${lk.reads.join(", ")}`}</Muted> : null}
            {lk.readBy.length ? <Muted>{`Read by: ${lk.readBy.join(", ")}`}</Muted> : null}
            {lk.reads.length || lk.readBy.length ? null : <Muted>None of your apps.</Muted>}
          </>
        )}
        {bad && <Banner>{"Couldn't load the full details. This is what the listing says; Get tries the download again."}</Banner>}
        <Muted>{key ? `Publisher ${key}` : "Publisher not shown"}</Muted>
      </ScrollView>
      <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: s(2) }}>
        <Btn label="Cancel" kind="ghost" onPress={onClose} />
        <Btn label="Get" kind="primary" onPress={onGet} />
      </View>
    </>
  );
}

/** A pack before you get it: each app and what it asks for, the folder they go in, and its rules, which arrive switched off. */
export function PackSheet({ k, listings, onGet, onClose }: { k: Pack | null; listings: Listing[]; onGet: (k: Pack) => void; onClose: () => void }) {
  const tall = useWindowDimensions().height * 0.7;
  return (
    <Sheet open={!!k} onClose={onClose} panel>
      {k && <PackBody key={k.id} k={k} listings={listings} tall={tall} onGet={() => (onClose(), onGet(k))} onClose={onClose} />}
    </Sheet>
  );
}

function PackBody({ k, listings, tall, onGet, onClose }: { k: Pack; listings: Listing[]; tall: number; onGet: () => void; onClose: () => void }) {
  const by = new Map(listings.map((p) => [p.utopia.id, p])), name = (id: string) => library.get(id)?.name ?? by.get(id)?.name ?? id, mine = folderFor(k);
  const wf = k.rules.length > 0 && !k.apps.includes(WORKFLOWS) && !library.get(WORKFLOWS); // the rules' home comes too
  return (
    <>
      <ScrollView style={{ maxHeight: tall }} contentContainerStyle={{ gap: s(3) }}>
        <View style={{ flexDirection: "row", gap: s(3), alignItems: "center" }}>
          <Icon icon={k.icon} size={56} />
          <View style={{ flex: 1 }}>
            <H>{k.name}</H>
            <Muted>{`Pack · ${k.apps.length} apps`}</Muted>
          </View>
        </View>
        <Muted>{k.description}</Muted>
        <Head>Apps</Head>
        {[...k.apps, ...(wf ? [WORKFLOWS] : [])].map((id) => {
          const p = library.get(id) ?? by.get(id), asks = (p?.utopia.permissions ?? []).map((x) => WHY[x] ?? x);
          return (
            <View key={id} style={{ flexDirection: "row", gap: s(3), alignItems: "center" }}>
              <Icon icon={p?.utopia.icon} color={p?.utopia.color} size={36} />
              <View style={{ flex: 1 }}>
                <Text style={{ color: c.text, fontSize: t.md, fontWeight: "600" }}>{`${p?.name ?? id}${id === WORKFLOWS && wf ? ", for the rules" : ""}`}</Text>
                <Muted>{library.get(id) ? "You have it" : !p ? "Not in Discover, so it's skipped" : asks.length ? asks.join(", ") : "Asks for nothing"}</Muted>
              </View>
            </View>
          );
        })}
        <Muted>Each app asks for these when you first open it, not before.</Muted>
        <Head>Folder</Head>
        <Muted>{mine ? `Into your ${mine.name} folder.` : `A new folder on your home screen: ${k.folder}.`}</Muted>
        {k.rules.length ? (
          <>
            <Head>Rules, off until you turn them on</Head>
            {k.rules.map((r) => <Muted key={r.id}>• {ruleText(r, name)}</Muted>)}
            <Muted>A rule runs once you turn it on in Workflows and allow its apps in Your data.</Muted>
          </>
        ) : null}
      </ScrollView>
      <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: s(2) }}>
        <Btn label="Cancel" kind="ghost" onPress={onClose} />
        <Btn label="Get pack" kind="primary" onPress={onGet} />
      </View>
    </>
  );
}
