import { Redirect, Stack, router } from "expo-router";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ScrollView, Text, View } from "react-native";
import { theme } from "../renderer/theme";
import { Banner, Btn, Card, H, Icon, Muted, page } from "../renderer/ui";
import { counts, incoming, library, receive, type Choice, type Shared } from "../utopia/device";
import { askLines } from "../utopia/channel";
import { newId } from "../utopia/id";
import { WHY } from "../utopia/why";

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
  const finish = (how: Choice) => { try { setId(receive(shared, how)); } catch (e) { setError((e as Error).message.split("\n")[0]); } };
  useEffect(() => void (step === "go" && finish({ app })), [step]); // eslint-disable-line react-hooks/exhaustive-deps
  const cancel = () => (router.canGoBack() ? router.back() : router.replace("/"));

  if (id) return <Redirect href={{ pathname: "/app/[id]", params: { id } }} />;
  if (what instanceof Error) return <Muted>{what.message}</Muted>;
  const have = what.have, more = what.more;
  const asks = [...more.permissions.map((p) => WHY[p] ?? p), ...(more.hosts.length ? [`Load content from ${more.hosts.join(", ")}`] : []), ...more.connectors.map((c) => `Use your ${c} account`), ...more.uses.map((u) => `Read your ${library.get(u.split("/")[0])?.name ?? u.split("/")[0]} › ${u.split("/")[1]}`), ...askLines(more)];
  const here = app === "both" ? undefined : library.data(pkg.utopia.id), mine = new Map(counts(here));
  const lists = counts(data), extra = Object.keys(data ?? {}).length - lists.length;

  return (
    <ScrollView contentContainerStyle={[page, { paddingBottom: 60 }]}>
      <Stack.Screen options={{ title: step === "app" ? "Same id, different app" : `Open ${pkg.name}` }} />
      <View style={{ flexDirection: "row", gap: 12, alignItems: "center" }}>
        <Icon icon={pkg.utopia.icon} color={pkg.utopia.color} size={56} />
        <View style={{ flex: 1 }}>
          <H>{pkg.name}</H>
          <Muted>{pkg.description}</Muted>
        </View>
      </View>
      {step === "app" && have && (
        <>
          <Muted>
            {what.replace
              ? `You already have ${have.name} under the same id, and this isn't an update from its publisher, so it may be a different app.`
              : `You have ${have.name} from a publisher, and this isn't from them, so it can't replace it.`}
          </Muted>
          <Card>
            <Bold>What it asks for that {have.name} didn't:</Bold>
            {asks.length ? asks.map((a) => <Muted key={a}>• {a}</Muted>) : <Muted>Nothing more.</Muted>}
          </Card>
          {what.replace && <Btn label={`Replace ${have.name}`} kind="primary" onPress={() => (data ? setApp("replace") : finish({ app: "replace" }))} />}
          {what.replace && <Muted>Your data stays, and you'll be asked to allow the new app again. History, in the app menu, can bring {have.name} back.</Muted>}
          <Btn label="Keep both" kind={what.replace ? "default" : "primary"} onPress={() => (data ? setApp("both") : finish({ app: "both" }))} />
          <Muted>Installs it beside yours as {pkg.name} {what.copy.slice(pkg.utopia.id.length + 1)}.</Muted>
          <Btn label="Cancel" kind="ghost" onPress={cancel} />
        </>
      )}
      {step === "breaks" && (
        <>
          <Card>
            <Bold>This update changes data other apps read</Bold>
            {what.breaks.map((b) => <Muted key={b.key}>• {b.gone ? `${b.key} is no longer shared` : `${b.key} loses ${b.fields.join(", ")}`}; read by {b.apps.join(", ")}</Muted>)}
          </Card>
          <Btn label="Update anyway" kind="primary" onPress={() => setWarned(true)} />
          <Btn label="Cancel" kind="ghost" onPress={cancel} />
        </>
      )}
      {step === "data" && (
        <>
          <Card>
            <Bold>This link carries data</Bold>
            {lists.map(([k, n]) => <Muted key={k}>• {k}: {n} item{n === 1 ? "" : "s"}{mine.has(k) ? ` (you have ${mine.get(k)})` : ""}</Muted>)}
            {extra > 0 && <Muted>• {extra} other setting{extra === 1 ? "" : "s"}</Muted>}
          </Card>
          <Muted>{here ? "Add keeps yours and adds what's new. Replace swaps yours for this. Ignore keeps only yours." : "Add starts the app with this data. Ignore opens it without."}</Muted>
          <Btn label={here ? "Add to mine" : "Add"} kind="primary" onPress={() => finish({ app, data: "add" })} />
          {here && <Btn label="Replace mine" kind="danger" onPress={() => finish({ app, data: "replace" })} />}
          <Btn label="Ignore the data" onPress={() => finish({ app, data: "ignore" })} />
          <Btn label="Cancel" kind="ghost" onPress={cancel} />
        </>
      )}
      {step === "go" && !error && <Muted>Opening…</Muted>}
      {error ? <Banner>{error}</Banner> : null}
    </ScrollView>
  );
}
