import { Redirect, Stack, router } from "expo-router";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ScrollView, Text, View } from "react-native";
import { theme } from "../renderer/theme";
import { Banner, Btn, Card, H, Icon, Muted, page } from "../renderer/ui";
import { counts, fromLink, incoming, library, receive, type Choice, type Shared } from "../utopia/device";
import { askLines } from "../utopia/channel";
import { newId } from "../utopia/id";
import { deviceKind } from "../utopia/platform";
import { hereDevices, wontWork } from "../utopia/targets";
import { why } from "../utopia/why";
import { parseLive } from "../utopia/live";
import { codeOf } from "../utopia/onebox";

import { howToFix } from "./failure";
import { w as tw } from "./strings/localize";
const c = theme.color;

/** Shared things waiting on /open?k=…: kept in memory, never in the URL. */
const held = new Map<string, Shared>();
export const heldFor = (k: string) => held.get(k);

/** Every way an app arrives (link, file, QR, Create): opens at once when there's nothing to ask, else asks on /open. */
export function take(s: Shared, nav: "push" | "replace" = "push", ask = nav) {
  const w = incoming(s.pkg);
  if (!s.data && w.kind !== "other" && !w.breaks.length) return router[nav]({ pathname: "/app/[id]", params: { id: receive(s) } });
  const k = newId();
  held.set(k, s);
  router[ask]({ pathname: "/open", params: { k } });
}

/** What a pasted or scanned Utopia code is (the one box uses the same rule). */
export const codeKind = codeOf;
/** Acts on a Utopia code from the scanner or the one box: joins the share, pairs sync, joins a live game as a controller, or takes in the app. False when it isn't one. */
export async function openCode(text: string, nav: "push" | "replace" = "push"): Promise<boolean> {
  const x = text.trim(), kind = codeKind(x);
  if (kind === "sync") {
    library.setSync(JSON.parse(x.slice(12)));
    void library.sync().catch(() => undefined);
    router[nav]("/settings/storage" as never);
  } else if (kind === "share") {
    const c = await library.join(x);
    router[nav]({ pathname: "/app/[id]", params: { id: c.app } });
  } else if (kind === "live") {
    const l = parseLive(x)!;
    router[nav]({ pathname: "/play/[code]", params: { code: l.code, ...(l.relay ? { relay: l.relay } : {}) } } as never);
  } else if (kind === "app") take(fromLink(x), nav);
  return !!kind;
}

const Bold = ({ children }: { children: ReactNode }) => <Text style={{ color: c.text, fontWeight: "600" }}>{children}</Text>;

/** A shared app before it's taken in: another app on its id asks Replace, Keep both or Cancel; data it carries asks Add, Replace or Ignore. */
export function Incoming({ shared }: { shared: Shared }) {
  const { pkg, data } = shared;
  const what = useMemo(() => { try { return incoming(pkg); } catch (e) { return e as Error; } }, [pkg]);
  const [app, setApp] = useState<Choice["app"]>();
  const [id, setId] = useState("");
  const [error, setError] = useState("");
  const [warned, setWarned] = useState(false);
  const step = what instanceof Error ? "error" : what.kind === "other" && !app ? "app" : what.breaks.length && what.kind !== "other" && !warned ? "breaks" : data ? "data" : "go";
  const finish = (how: Choice) => { try { setId(receive(shared, how)); } catch (e) { setError(howToFix(e)); } };
  useEffect(() => void (step === "go" && finish({ app })), [step]); // eslint-disable-line react-hooks/exhaustive-deps
  const cancel = () => (router.canGoBack() ? router.back() : router.replace("/"));

  if (id) return <Redirect href={{ pathname: "/app/[id]", params: { id } }} />;
  if (what instanceof Error) return <Muted>{what.message}</Muted>;
  const have = what.have, more = what.more;
  const asks = [...more.permissions.map((p) => why(p)), ...(more.hosts.length ? [tw("Load content from {hosts}", { hosts: more.hosts.join(", ") })] : []), ...more.connectors.map((c) => tw("Use your {c} account", { c })), ...more.uses.map((u) => tw("Read your {app} › {key}", { app: library.get(u.split("/")[0])?.name ?? u.split("/")[0], key: u.split("/")[1] })), ...askLines(more)];
  const here = app === "both" ? undefined : library.data(pkg.utopia.id), mine = new Map(counts(here));
  const lists = counts(data), extra = Object.keys(data ?? {}).length - lists.length;

  return (
    <ScrollView contentContainerStyle={[page, { paddingBottom: 60 }]}>
      <Stack.Screen options={{ title: step === "app" ? tw("Same id, different app") : tw("Open {name}", { name: pkg.name }) }} />
      <View style={{ flexDirection: "row", gap: 12, alignItems: "center" }}>
        <Icon icon={pkg.utopia.icon} color={pkg.utopia.color} size={56} />
        <View style={{ flex: 1 }}>
          <H>{pkg.name}</H>
          <Muted>{pkg.description}</Muted>
          {wontWork(pkg, hereDevices(deviceKind())).map((x) => <Muted key={x}>{x}</Muted>)}
        </View>
      </View>
      {step === "app" && have && (
        <>
          <Muted>
            {what.replace
              ? tw("You already have {name} under the same id, and this isn't an update from its publisher, so it may be a different app.", { name: have.name })
              : tw("You have {name} from a publisher, and this isn't from them, so it can't replace it.", { name: have.name })}
          </Muted>
          <Card>
            <Bold>{tw("What it asks for that {name} didn't:", { name: have.name })}</Bold>
            {asks.length ? asks.map((a) => <Muted key={a}>• {a}</Muted>) : <Muted>{tw("Nothing more.")}</Muted>}
          </Card>
          {what.replace && <Btn label={tw("Replace {name}", { name: have.name })} kind="primary" onPress={() => (data ? setApp("replace") : finish({ app: "replace" }))} />}
          {what.replace && <Muted>{tw("Your data stays, and you'll be asked to allow the new app again. History, in the app menu, can bring {name} back.", { name: have.name })}</Muted>}
          <Btn label={tw("Keep both")} kind={what.replace ? "default" : "primary"} onPress={() => (data ? setApp("both") : finish({ app: "both" }))} />
          <Muted>{tw("Installs it beside yours as {name} {p4}.", { name: pkg.name, p4: what.copy.slice(pkg.utopia.id.length + 1) })}</Muted>
          <Btn label={tw("Cancel")} kind="ghost" onPress={cancel} />
        </>
      )}
      {step === "breaks" && (
        <>
          <Card>
            <Bold>{tw("This update changes data other apps read")}</Bold>
            {what.breaks.map((b) => <Muted key={b.key}>• {tw(b.gone ? "{key} is no longer shared; read by {apps}" : "{key} loses {fields}; read by {apps}", { key: b.key, fields: b.fields.join(", "), apps: b.apps.join(", ") })}</Muted>)}
          </Card>
          <Btn label={tw("Update anyway")} kind="primary" onPress={() => setWarned(true)} />
          <Btn label={tw("Cancel")} kind="ghost" onPress={cancel} />
        </>
      )}
      {step === "data" && (
        <>
          <Card>
            <Bold>{tw("This link carries data")}</Bold>
            {lists.map(([k, n]) => <Muted key={k}>• {k}: {tw(n === 1 ? "1 item" : "{n} items", { n })}{mine.has(k) ? " " + tw("(you have {n})", { n: mine.get(k) }) : ""}</Muted>)}
            {extra > 0 && <Muted>• {tw(extra === 1 ? "1 other setting" : "{n} other settings", { n: extra })}</Muted>}
          </Card>
          <Muted>{here ? tw("Add keeps yours and adds what's new. Replace swaps yours for this. Ignore keeps only yours.") : tw("Add starts the app with this data. Ignore opens it without.")}</Muted>
          <Btn label={here ? tw("Add to mine") : tw("Add")} kind="primary" onPress={() => finish({ app, data: "add" })} />
          {here && <Btn label={tw("Replace mine")} kind="danger" onPress={() => finish({ app, data: "replace" })} />}
          <Btn label={tw("Ignore the data")} onPress={() => finish({ app, data: "ignore" })} />
          <Btn label={tw("Cancel")} kind="ghost" onPress={cancel} />
        </>
      )}
      {step === "go" && !error && <Muted>{tw("Opening…")}</Muted>}
      {error ? <Banner>{error}</Banner> : null}
    </ScrollView>
  );
}
