import { useEffect, useState } from "react";
import { ScrollView, Text, View } from "react-native";
import { glyph } from "../renderer/kit";
import { theme } from "../renderer/theme";
import { Btn, H, Sheet } from "../renderer/ui";
import { soloApp } from "../utopia/solo";
import { t as tr } from "./strings";

const { color: c, size: t, space: s } = theme;
const KEY = "utopia:intro"; // this device has seen it
const CARDS = [["apps", "apps"], ["lock-outline", "data"], ["add", "make"]] as const; // icon, then the card's words in strings/en.ts (intro.<key>Title, intro.<key>Body)

const heard = new Set<() => void>();
/** Settings: show the intro again. */
export const showIntro = () => heard.forEach((f) => f());
/** Whether the first launch should show it: nothing seen yet, landing on home (not a link into an app or a page), not one-app mode, and not shown as one app. */
/** The intro has been seen on this device (so other first-visit notes can wait for it). */
export const introSeen = () => !!globalThis.localStorage.getItem(KEY);
export const introDue = (path: string, locked: boolean) => path === "/" && !locked && !soloApp() && !globalThis.localStorage.getItem(KEY);

/** Three short cards and one Start button. Opens once per device, when the router is `ready` (the page it opened on counts), and whenever Settings asks. */
export function Intro({ path, ready, locked }: { path: string; ready: boolean; locked: boolean }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!ready) return;
    const t = setTimeout(() => introDue(path, locked) && (globalThis.localStorage.setItem(KEY, "1"), setOpen(true))); // marked as soon as it shows, so closing any way counts
    return () => clearTimeout(t);
  }, [ready]); // eslint-disable-line react-hooks/exhaustive-deps -- once: a later move to another page isn't a launch
  useEffect(() => { const f = () => setOpen(true); heard.add(f); return () => void heard.delete(f); }, []);
  return (
    <Sheet open={open} onClose={() => setOpen(false)}>
      <View accessibilityLabel={tr("intro.title")} style={{ width: "100%", maxWidth: 420, maxHeight: "100%", backgroundColor: c.bg, borderRadius: theme.round.lg, borderWidth: 1, borderColor: c.border, padding: s(5), gap: s(4) }}>
        <H>{tr("intro.title")}</H>
        <ScrollView contentContainerStyle={{ gap: s(3) }}>
          {CARDS.map(([icon, k]) => (
            <View key={k} style={{ flexDirection: "row", gap: s(3), backgroundColor: c.surface, borderRadius: theme.round.md, padding: s(4) }}>
              <View style={{ width: 28, alignItems: "center", paddingTop: 2 }}>{glyph(icon, 22, c.accent)}</View>
              <View style={{ flex: 1, gap: s(1) }}>
                <Text style={{ color: c.text, fontSize: t.lg, fontWeight: "600" }}>{tr(`intro.${k}Title`)}</Text>
                <Text style={{ color: c.muted, fontSize: t.sm, lineHeight: 19 }}>{tr(`intro.${k}Body`)}</Text>
              </View>
            </View>
          ))}
        </ScrollView>
        <Btn label={tr("intro.start")} kind="primary" onPress={() => setOpen(false)} />
      </View>
    </Sheet>
  );
}
