import { router } from "expo-router";
import { useEffect, useState } from "react";
import { Platform, Switch, Text, View } from "react-native";
import { theme } from "../../renderer/theme";
import { Btn, Field, Muted, Row, Section } from "../../renderer/ui";
import { library } from "../../utopia/device";
import { hasCode, lockTo, lockedApp, showAll } from "../../utopia/lock";
import { passkeyOn, setPasskeyOn, webPasskeySupported } from "../../utopia/webPasskey";
import type { SectionProps } from ".";
import { t as tr } from "../strings";
import { More } from "./more";

const { color: c, size: t, space: s } = theme;

const PIN_TIP = {
  android: "Android then pins the screen too, so the phone stays in Utopia. In Android Settings › Security › App pinning, turn on locking the phone before unpinning so nobody can unpin it by holding Back and Overview.",
  ios: "For a full lock on iPhone, also turn on Guided Access (Settings › Accessibility › Guided Access) and triple-click the side button in Utopia.",
  web: "It can't stop someone closing the window.",
};

/** One app only: Utopia opens straight into it and shows nothing else, until you change it here. */
export function OneApp({ say }: SectionProps) {
  const [hello, setHello] = useState<boolean | null>(null); // web: Touch ID / Windows Hello for the exit check, off until turned on
  useEffect(() => void (Platform.OS === "web" && webPasskeySupported().then((ok) => setHello(ok ? passkeyOn() : null))), []);
  const now = lockedApp(), [find, setFind] = useState(""), [pick, setPick] = useState(now ?? ""), [pin, setPin] = useState("");
  const all = library.all(), chosen = all.find((a) => a.utopia.id === pick), current = all.find((a) => a.utopia.id === now);
  const shown = all.filter((a) => a.name.toLowerCase().includes(find.trim().toLowerCase())).slice(0, 8);
  const lock = () => {
    try {
      lockTo(pick, pin);
      router.replace(`/app/${pick}`);
    } catch (e) {
      say((e as Error).message);
    }
  };
  return (
    <Section title={tr("oneApp.title")}>
      <Muted>Opens straight into one app and hides the rest. Come back here from the gear in that app.</Muted>
      {current && (
        <Row>
          <View style={{ flex: 1 }}><Text style={{ color: c.text, fontSize: t.lg }}>Showing only {current.utopia.icon} {current.name}{hasCode() ? " · exit code on" : ""}</Text></View>
          <Btn label="Show all apps" onPress={() => (showAll(), router.canDismiss() && router.dismissAll(), router.replace("/"))} />
        </Row>
      )}
      <Field value={find} onChangeText={setFind} placeholder="Find an app" accessibilityLabel="Find an app to show alone" />
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: s(2) }}>
        {shown.map((a) => <Btn key={a.utopia.id} label={`${a.utopia.icon ?? ""} ${a.name}`.trim()} kind={pick === a.utopia.id ? "primary" : "ghost"} onPress={() => setPick(a.utopia.id)} />)}
      </View>
      <Field value={pin} onChangeText={(x) => setPin(x.replace(/\D/g, ""))} keyboardType="number-pad" secureTextEntry maxLength={12} placeholder={now && hasCode() ? "New exit code (empty keeps yours)" : "Exit code (optional, 4+ digits)"} accessibilityLabel="Exit code" />
      <Btn label={chosen ? `Show only ${chosen.name}` : "Choose an app first"} kind="primary" disabled={!chosen || (pin.length > 0 && pin.length < 4)} onPress={lock} />
      <Muted>With an exit code, leaving takes Face ID, fingerprint or the code.</Muted>
      {/* the web's Touch ID / Windows Hello switch, and each platform's tip for a full lock: rare, so under More */}
      <More>
        {hello !== null && (
          <Row title="Touch ID or Windows Hello instead of the code" sub="Saves a passkey for this site on the first check" right={<Switch value={hello} onValueChange={(v) => (setPasskeyOn(v), setHello(v))} accessibilityLabel="Use Touch ID or Windows Hello for the exit code" trackColor={{ true: c.accent, false: c.border }} thumbColor={c.white} />} />
        )}
        <Muted>{PIN_TIP[Platform.OS === "android" ? "android" : Platform.OS === "ios" ? "ios" : "web"]}</Muted>
      </More>
    </Section>
  );
}
