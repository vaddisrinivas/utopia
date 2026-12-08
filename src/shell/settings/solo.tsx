import { router } from "expo-router";
import { useState } from "react";
import { Platform, Text, View } from "react-native";
import { theme } from "../../renderer/theme";
import { Btn, Field, Muted, Row, Section } from "../../renderer/ui";
import { addToLauncher, library, type Launch } from "../../utopia/device";
import { lockedApp } from "../../utopia/lock";
import { children, isChild, setChild, showAsOne, soloApp, stopSolo } from "../../utopia/solo";
import type { SectionProps } from ".";
import { t as tr } from "../strings";

const { color: c, size: t, space: s } = theme;

// What each platform can do with a child app, said plainly (Mac's native app shows the Dock wording at the button).
const CHILD_ABOUT = "Pick apps to show on your device's own launcher as apps of their own: each has its own name and icon, opens Utopia straight into that app, and shares this one library.";
const CHILD_LIMITS = Platform.OS === "web"
  ? "On the web each app installs as its own app (a PWA): same device, same library. On iPhone and iPad, each Home Screen web app gets its own storage, so it joins your library through sync on first open."
  : Platform.OS === "android"
    ? "On Android each app gets a pinned shortcut with its own name and icon (some launchers add a small Utopia badge; that's Android's rule)."
    : "Apple doesn't let apps add their own Home Screen icons, so use the web route (Add to Home Screen in Safari) or a Shortcut that opens the app. The steps show when you add one.";

const ABOUT = "Utopia opens straight into one app and takes its name, colour and icon, with no home screen or Discover in the way. It isn't a lock (that's One app only, above): no code is asked, and that app's ⋯ menu always has Open Utopia, for everything else, and Stop showing as one app. On this device only; it doesn't sync.";
// What it can't change, said plainly per platform.
const LIMITS = Platform.OS === "web"
  ? "In the browser it changes the tab, the bar colour and what Install (or Add to Home Screen) gives. A Utopia icon already on a home screen keeps its name and picture."
  : "Your phone's home-screen icon, its name and the opening splash stay Utopia's: iOS and Android don't let an installed app rename or redraw itself. Apps with icons of their own on the home screen come later.";

/** Shown as one app (solo.ts): Utopia opens straight into one app and wears it. Not a lock: that's One app only, above. */
export function ShowAsOne({ say, changed }: SectionProps) {
  const now = soloApp(), [find, setFind] = useState(""), [pick, setPick] = useState(now ?? "");
  const all = library.all(), chosen = all.find((a) => a.utopia.id === pick), current = all.find((a) => a.utopia.id === now);
  const shown = all.filter((a) => a.name.toLowerCase().includes(find.trim().toLowerCase())).slice(0, 8);
  const go = () => {
    if (!chosen) return;
    showAsOne(chosen);
    router.canDismiss() && router.dismissAll();
    router.replace(`/app/${chosen.utopia.id}`);
  };
  return (
    <Section title={tr("showAsOne.title")}>
      <Muted>{ABOUT}</Muted>
      {current && (
        <Row>
          <View style={{ flex: 1 }}><Text style={{ color: c.text, fontSize: t.lg }}>Showing as {current.utopia.icon} {current.name}</Text></View>
          <Btn label="Stop" onPress={() => (stopSolo(), setPick(""), changed(), say("Utopia shows all your apps again"))} />
        </Row>
      )}
      {lockedApp() && <Muted>One app only (above) is on, and it comes first until you turn it off.</Muted>}
      <Field value={find} onChangeText={setFind} placeholder="Find an app" accessibilityLabel="Find an app to show Utopia as" />
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: s(2) }}>
        {shown.map((a) => <Btn key={a.utopia.id} label={`${a.utopia.icon ?? ""} ${a.name}`.trim()} kind={pick === a.utopia.id ? "primary" : "ghost"} onPress={() => setPick(a.utopia.id)} />)}
      </View>
      <Btn label={chosen ? `Show as ${chosen.name}` : "Choose an app first"} kind="primary" disabled={!chosen || chosen.utopia.id === now} onPress={go} />
      <Muted>{LIMITS}</Muted>
      <ChildApps />
    </Section>
  );
}

const addLabel = Platform.OS === "ios" ? "Add to Home Screen" : Platform.OS === "android" ? "Add to Home Screen" : "Add to this device";

/** T12 · Apps of their own on the device's launcher: pick which apps show as children, then add each to the launcher (its name and icon). */
function ChildApps() {
  const [find, setFind] = useState(""), [picked, setPicked] = useState<string[]>(children);
  const [launch, setLaunch] = useState<Launch | null>(null);
  const all = library.all();
  const chosen = all.filter((a) => picked.includes(a.utopia.id));
  const shown = all.filter((a) => a.name.toLowerCase().includes(find.trim().toLowerCase())).slice(0, 8);
  const toggle = (id: string) => (setChild(id, !isChild(id)), setPicked(children()));
  const add = (id: string) => void (async () => setLaunch(await addToLauncher(library.get(id)!)))();
  return (
    <View style={{ gap: s(2), borderTopWidth: 1, borderTopColor: c.border, paddingTop: s(3), marginTop: s(2) }}>
      <Text style={{ color: c.text, fontSize: t.lg, fontWeight: "600" }}>Apps of their own</Text>
      <Muted>{CHILD_ABOUT}</Muted>
      <Field value={find} onChangeText={setFind} placeholder="Find an app" accessibilityLabel="Find an app to add to your launcher" />
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: s(2) }}>
        {shown.map((a) => (
          <Btn key={a.utopia.id} label={`${picked.includes(a.utopia.id) ? "✓" : "+"} ${a.utopia.icon ?? ""} ${a.name}`.replace(/\s+/g, " ").trim()}
            kind={picked.includes(a.utopia.id) ? "primary" : "ghost"} onPress={() => toggle(a.utopia.id)} />
        ))}
      </View>
      {chosen.map((a) => (
        <Row key={a.utopia.id}>
          <View style={{ flex: 1 }}><Text style={{ color: c.text, fontSize: t.md }}>{a.utopia.icon} {a.name}</Text></View>
          <Btn label={addLabel} onPress={() => add(a.utopia.id)} />
        </Row>
      ))}
      {launch && (
        <View style={{ gap: s(1) }}>
          <Text style={{ color: c.text, fontSize: t.md, fontWeight: "600" }}>{launch.title}</Text>
          {launch.steps?.map((step, i) => <Muted key={i}>• {step}</Muted>)}
        </View>
      )}
      <Muted>{CHILD_LIMITS}</Muted>
    </View>
  );
}
