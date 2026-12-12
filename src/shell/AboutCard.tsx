import { View } from "react-native";
import { Muted } from "../renderer/ui";
import type { UtopiaPackage } from "../utopia/package";
import { w } from "./strings/localize";

/** What an app says about itself (utopia.about: why, done when, never for, assumes), on its page. Nothing about engagement, and nothing about how it is built. */
export function AboutCard({ pkg }: { pkg: UtopiaPackage }) {
  const a = pkg.utopia.about;
  return (
    <View style={{ alignSelf: "stretch", gap: 4 }}>
      {a?.purpose ? <Muted>{w("Why: {text}", { text: a.purpose })}</Muted> : null}
      {a?.doneWhen ? <Muted>{w("Done when: {text}", { text: a.doneWhen })}</Muted> : null}
      {a?.nonGoals?.length ? <Muted>{w("Not for: {text}", { text: a.nonGoals.join("; ") })}</Muted> : null}
      {a?.assumptions?.length ? <Muted>{w("It assumes: {text}", { text: a.assumptions.join("; ") })}</Muted> : null}
    </View>
  );
}
