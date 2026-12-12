import { router } from "expo-router";
import { useEffect, useState } from "react";
import { ScrollView, Text, View } from "react-native";
import { glyph } from "../renderer/kit";
import { theme } from "../renderer/theme";
import { lh } from "./strings";
import { Btn, H, Muted, Sheet } from "../renderer/ui";
import { soloApp } from "../utopia/solo";
import { SysApp } from "./sys";
import { t as tr } from "./strings";

const { color: c, size: t, space: s } = theme;
const KEY = "utopia:intro"; // this device has seen it

/** More ways in, each a button under the two choices (Sign in with Google adds itself here). `close` ends the welcome. */
export const introWays: { label: string; icon?: string; onPress: (close: () => void) => void }[] = [];

const heard = new Set<() => void>();
/** Settings: show the intro again. */
export const showIntro = () => heard.forEach((f) => f());
/** The intro has been seen on this device (so other first-visit notes can wait for it). */
export const introSeen = () => !!globalThis.localStorage.getItem(KEY);
/** Whether the first launch should show it: nothing seen yet, landing on home (not a link into an app or a page), not one-app mode, and not shown as one app. */
export const introDue = (path: string, locked: boolean) => path === "/" && !locked && !soloApp() && !globalThis.localStorage.getItem(KEY);

/** The welcome: Start fresh, bring your apps from another device (scan its pairing code, or type its sync code), or get them back with no device left (Google, a backup, the code). Opens once per device, when the router is `ready` (the page it opened on counts), and whenever Settings asks. */
export function Intro({ path, ready, locked }: { path: string; ready: boolean; locked: boolean }) {
  const [open, setOpen] = useState(false), [pair, setPair] = useState(false), [lost, setLost] = useState(false), close = () => (setOpen(false), setPair(false), setLost(false));
  const go = (to: string) => (close(), router.push(to as never));
  useEffect(() => {
    if (!ready) return;
    const t = setTimeout(() => introDue(path, locked) && (globalThis.localStorage.setItem(KEY, "1"), setOpen(true))); // marked as soon as it shows, so closing any way counts
    return () => clearTimeout(t);
  }, [ready]); // eslint-disable-line react-hooks/exhaustive-deps -- once: a later move to another page isn't a launch
  useEffect(() => { const f = () => setOpen(true); heard.add(f); return () => void heard.delete(f); }, []);
  return (
    <Sheet open={open} onClose={close}>
      <View accessibilityLabel={tr("intro.title")} style={{ width: "100%", maxWidth: 420, maxHeight: "100%", backgroundColor: c.bg, borderRadius: theme.round.lg, borderWidth: 1, borderColor: c.border, padding: s(6), gap: s(4) }}>
        {pair ? (
          <>
            <H>{tr("intro.pairTitle")}</H>
            <ScrollView contentContainerStyle={{ gap: s(3) }}>
              <Muted>{tr("intro.pairBody")}</Muted>
              <Btn icon="qr-code-scanner" label={tr("intro.scan")} kind="primary" onPress={() => (close(), router.push("/scan"))} />
              <SysApp id="storage" params={{ only: "relay" }} />
            </ScrollView>
            <Btn label={tr("intro.back")} kind="ghost" onPress={() => setPair(false)} />
          </>
        ) : lost ? (
          <>
            {/* lost every device: whatever survives (docs/guide/storage.md "Lost all your devices") */}
            <H>{tr("intro.lostTitle")}</H>
            <Muted>{tr("intro.lostBody")}</Muted>
            <Btn icon="login" label={tr("intro.google")} kind="primary" onPress={() => go("/settings/storage")} />
            <Btn icon="restore" label={tr("intro.backup")} onPress={() => go("/settings/backup")} />
            <Btn icon="key" label={tr("intro.code")} onPress={() => (setLost(false), setPair(true))} />
            <Btn label={tr("intro.back")} kind="ghost" onPress={() => setLost(false)} />
          </>
        ) : (
          <>
            {glyph("waving-hand", 40, c.accent)}
            <View style={{ gap: s(2) }}>
              <H>{tr("intro.title")}</H>
              <Text style={{ color: c.muted, fontSize: t.md, lineHeight: lh(22) }}>{tr("intro.body")}</Text>
            </View>
            <View style={{ gap: s(2) }}>
              <Btn label={tr("intro.start")} kind="primary" onPress={close} />
              <Btn icon="devices" label={tr("intro.pair")} onPress={() => setPair(true)} />
              <Btn icon="restore" label={tr("intro.lost")} kind="ghost" onPress={() => setLost(true)} />
              {introWays.map((w) => <Btn key={w.label} icon={w.icon} label={w.label} kind="ghost" onPress={() => w.onPress(close)} />)}
            </View>
          </>
        )}
      </View>
    </Sheet>
  );
}
