import { Stack, router } from "expo-router";
import { useState } from "react";
import { ScrollView, Switch } from "react-native";
import { theme } from "../renderer/theme";
import { glyph } from "../renderer/kit";
import { Muted, page, Row } from "../renderer/ui";
import { AppIcon } from "../shell/AppIcon";
import { FlowRuns } from "../shell/FlowRuns";
import { library } from "../utopia/device";
import { links } from "../utopia/perms";
import { callable, linksOn, setLinks } from "../utopia/runlink";
import { link } from "../brand";

const c = theme.color;

/** Where your data flows: what each app shares, what it reads from others, and whether workflows and links may use it. */
export default function Data() {
  const [, redraw] = useState(0);
  const apps = library.all();
  return (
    <ScrollView contentContainerStyle={page}>
      <Stack.Screen options={{ title: "Your data" }} />
      <Muted>Apps keep their data to themselves. They read another app's data only if that app shares it and you allowed it when opening them. Workflows move new items between apps you switch on here; links (Shortcuts, Tasker, NFC tags) run actions only of apps you let them.</Muted>
      <Row onPress={() => router.push("/publish")} accessibilityLabel="Publish a list" title="Publish a list…" sub={<Muted>A read-only web page, RSS, calendar or JSON link anyone can open</Muted>} right={glyph("public", 24, c.accent)} />

      {apps.map((a) => {
        const u = a.utopia, on = library.flows(u.id);
        return (
          <Row key={u.id} left={<AppIcon app={a} size={40} />} title={a.name}
            sub={<>
              {u.shares?.length ? <Muted>Shares: {u.shares.join(", ")}</Muted> : null}
              {u.uses?.map((x) => {
                const [src, key] = x.split("/"), from = library.get(src)?.name ?? src;
                return (
                  <Row key={x} title={`${from} › ${key}`} sub={<Muted>{library.granted(u.id) ? `${a.name} reads it` : `not allowed yet`}</Muted>}
                    right={<Switch value={!links.isOff(u.id, x)} onValueChange={(v) => (links.set(u.id, x, v), redraw((n) => n + 1))} accessibilityLabel={`${a.name} reads ${from} ${key}`} trackColor={{ true: c.accent, false: c.border }} thumbColor={c.white} />} />
                );
              })}
              {callable([a]).length ? <Row title="Links can run actions" sub={<Muted>{link(`run/${u.id}/…`)}</Muted>}
                right={<Switch value={linksOn(u.id)} onValueChange={(v) => (setLinks(u.id, v), redraw((n) => n + 1))} accessibilityLabel={`Links can run ${a.name}'s actions`} trackColor={{ true: c.accent, false: c.border }} thumbColor={c.white} />} /> : null}
            </>}
            right={<Switch value={on} onValueChange={(v) => (library.setFlows(u.id, v), redraw((n) => n + 1))} accessibilityLabel={`Workflows can use ${a.name}`} trackColor={{ true: c.accent, false: c.border }} thumbColor={c.white} />} />
        );
      })}
      <FlowRuns />
    </ScrollView>
  );
}
