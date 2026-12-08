import * as Clipboard from "expo-clipboard";
import { Stack, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { ScrollView, Switch, Text } from "react-native";
import { theme } from "../renderer/theme";
import { Banner, Btn, Card, Empty, Icon, Muted, page, Row, toast } from "../renderer/ui";
import { myRelay } from "../utopia/connectors";
import { library } from "../utopia/device";
import { type Format, isPublished, link, setFormat, stateOf } from "../utopia/publish";
import { typeOfList } from "../utopia/types";

const c = theme.color;
const FORMATS: { f: Format; label: string }[] = [{ f: "page", label: "Web page" }, { f: "rss", label: "RSS feed" }, { f: "ics", label: "Calendar (ICS)" }, { f: "json", label: "JSON" }];

/** The lists of an app you can publish: its shared keys, plus any top-level list in its data. */
const listsOf = (app: string) => {
  const pkg = library.get(app), data = library.data(app) ?? {};
  return [...new Set([...(pkg?.utopia.shares ?? []), ...Object.keys(data).filter((k) => Array.isArray(data[k]))])];
};

/** Publish a list's data read-only: a web page, an RSS feed, an ICS calendar (event lists) and a JSON link, each on or off, by consent. */
export default function Publish() {
  const { app } = useLocalSearchParams<{ app?: string }>();
  const [, redraw] = useState(0);
  const relay = myRelay();
  const apps = library.all().filter((a) => (!app || a.utopia.id === app) && listsOf(a.utopia.id).length);
  const toggle = async (id: string, key: string, f: Format, on: boolean) => {
    try { await setFormat(id, key, f, on); } catch (e) { toast((e as Error).message); }
    redraw((n) => n + 1);
  };
  const copy = async (id: string, key: string, f: Format) => {
    const url = link(id, key, f);
    if (!url) return;
    await Clipboard.setStringAsync(url).then(() => toast("Link copied — anyone with it can read this list"), () => toast("Couldn't copy the link"));
  };
  return (
    <ScrollView contentContainerStyle={page}>
      <Stack.Screen options={{ title: "Publish" }} />
      <Muted>Publishing puts a list's data on your relay as a read-only link. Anyone with the link can read it; nobody can change your data through it. Turn a format off, or revoke, to take it down.</Muted>
      {!relay && <Banner>Set up a relay first in Settings → Storage — that's where a published list is served from.</Banner>}
      {apps.map((a) => {
        const id = a.utopia.id, pkg = a;
        return listsOf(id).map((key) => {
          const ev = typeOfList(pkg, key) === "event", s = stateOf(id, key), pub = isPublished(id, key);
          return (
            <Card key={`${id}/${key}`}>
              <Row left={<Icon icon={a.utopia.icon} color={a.utopia.color} size={40} />} title={`${a.name} — ${key}`}
                sub={<Muted>{pub ? "Public" : "Not published"}</Muted>} />
              {FORMATS.filter((x) => x.f !== "ics" || ev).map(({ f, label }) => {
                const on = !!s?.formats[f];
                return (
                  <Row key={f} title={label} line sub={on ? <Text numberOfLines={1} style={{ color: c.accent, fontSize: theme.size.sm }}>{link(id, key, f)}</Text> : undefined}
                    right={<Switch value={on} disabled={!relay} onValueChange={(v) => void toggle(id, key, f, v)} accessibilityLabel={`${label} for ${a.name} ${key}`} trackColor={{ true: c.accent, false: c.border }} thumbColor={c.white} />} />
                );
              })}
              {pub && <Row line>{FORMATS.filter((x) => (x.f !== "ics" || ev) && s?.formats[x.f]).map(({ f, label }) => (
                <Btn key={f} small kind="ghost" icon="content-copy" label={`Copy ${label}`} a11y={`Copy ${label} link for ${a.name} ${key}`} onPress={() => void copy(id, key, f)} />
              ))}</Row>}
            </Card>
          );
        });
      })}
      {!apps.length && <Empty icon="public" title="Nothing to publish" note="Install an app with a list first, then publish it from here." />}
    </ScrollView>
  );
}
