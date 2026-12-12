// The one approval for everything an app declares (ADR 0029), asked at first open; an update that adds something asks once for just the new things.
import { ScrollView, Text } from "react-native";
import { glyph } from "../renderer/kit";
import { theme } from "../renderer/theme";
import { Btn, Card, H, Muted, page, Row } from "../renderer/ui";
import { scheduleText, whileOpen } from "../../packages/runner/schedule";
import { askLines } from "../utopia/channel";
import { library, STOLEN } from "../utopia/device";
import { linkProblems } from "../utopia/home";
import { connectorAsks, schedules, type UtopiaPackage, type extraAsks } from "../utopia/package";
import { fingerprint, rev } from "../utopia/sign";
import { STARTERS } from "../utopia/bundled";
import { why } from "../utopia/why";
import { AboutCard } from "./AboutCard";
import { AppIcon } from "./AppIcon";
import { nm, w } from "./strings/localize";

type More = ReturnType<typeof extraAsks>;
const useLabel = (use: string, problem?: string) => {
  const [app, key] = use.split("/");
  return w("Read your {app} › {key}", { app: nm(library.get(app), app), key }) + (problem ? ` (${problem})` : "");
};
/** What the app asks for, one line each: everything it declares, or (`more`) only what an update added. */
export const asked = (pkg: UtopiaPackage, more?: More | null): string[] => {
  const m = pkg.utopia, u: More = more ?? { permissions: m.permissions ?? [], hosts: m.hosts ?? [], connectors: connectorAsks(m), uses: m.uses ?? [], reads: m.reads ?? [], writes: m.writes ?? [], subscribes: m.subscribes ?? [] };
  return [
    ...u.permissions.map((p) => why(p)),
    ...(u.hosts.length ? [w("Load content from {hosts}", { hosts: u.hosts.join(", ") })] : []),
    ...u.connectors.map((c) => w("Use your {c} account (you connect it in Settings → Connections)", { c })),
    ...u.uses.map((x) => useLabel(x, linkProblems(pkg)[x])),
    ...askLines(u),
  ];
};
/** Who made the copy on this device, in one line: signed by a publisher, shipped with Utopia, or not reviewed. */
export const publisher = (pkg: UtopiaPackage) => {
  const id = pkg.utopia.id, signer = library.signer(id), shipped = STARTERS.some((p) => p.utopia.id === id && rev(p) === rev(pkg));
  return { ok: !!signer || shipped, text: signer ? w("Signed by publisher {p1}", { p1: fingerprint(signer) }) : shipped ? w("Comes with Utopia.") : w("Not signed: only open apps you trust.") };
};

/** The first-open screen: what the app would like, then Allow. After an update, only what it added. */
export function Consent({ pkg, id, onAllow }: { pkg: UtopiaPackage; id: string; onAllow: () => void }) {
  const more = library.addedAsks(id), lines = asked(pkg, more), by = publisher(pkg);
  return (
    <ScrollView contentContainerStyle={[page, { alignItems: "center", paddingTop: 48 }]}>
      <AppIcon app={pkg} size={88} />
      <H>{nm(pkg)}</H>
      <Muted>{pkg.description ? w(pkg.description) : ""}</Muted>
      <AboutCard pkg={pkg} />
      <Card style={{ alignSelf: "stretch", gap: theme.space(2) }}>
        <Text style={{ color: theme.color.text, fontSize: theme.size.md, fontWeight: "600" }}>{more ? w("This update would also like:") : w("This app would like:")}</Text>
        {lines.map((l) => <Muted key={l}>• {l}</Muted>)}
        {!more && pkg.utopia.shares?.length ? <Muted>{w("It lets other apps you approve read: {keys}.", { keys: pkg.utopia.shares.join(", ") })}</Muted> : null}
        {!more && schedules(pkg).map((s, i) => <Muted key={`s${i}`}>• {scheduleText(s)}</Muted>)}
        {!more && schedules(pkg).length ? <Muted>{whileOpen()}</Muted> : null}
        <Row>{glyph(by.ok ? "verified-user" : "gpp-maybe", 16, theme.color.muted)}<Muted>{by.text}</Muted></Row>
        {library.stolen(id) ? <Muted>{STOLEN}</Muted> : null}
      </Card>
      <Muted>{w("You can change any of this later in the app's settings.")}</Muted>
      <Btn label={more ? w("Allow the new things & open") : w("Allow & open")} kind="primary" onPress={onAllow} />
    </ScrollView>
  );
}
