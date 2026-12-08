import { router } from "expo-router";
import { useEffect, useReducer } from "react";
import { View } from "react-native";
import { glyph } from "../../renderer/kit";
import { theme } from "../../renderer/theme";
import { Btn, Icon, Muted, Row, Section, toast, useAsk } from "../../renderer/ui";
import { relockMin, setRelockMin } from "../../utopia/applock";
import { library } from "../../utopia/device";
import { failuresOf, unhealthy } from "../../utopia/log";
import { Permissions } from "./permissions";
import { listen, removeApp, resetData } from "../undo";
import { t } from "../strings";

const s = theme.space;

/** Every installed app: what it may use, how much it keeps, and revoke, clear or remove (each clear or remove asks first, then offers Undo). */
export function Apps() {
  const [, redraw] = useReducer((n: number) => n + 1, 0), [asking, ask] = useAsk();
  useEffect(() => listen(redraw), []);
  const apps = library.all(), act = (fn: () => void) => (fn(), redraw());
  return (
    <Section title={t("apps.title")}>
      {asking}
      {apps.length ? null : <Muted>No apps installed.</Muted>}
      <Row title="Locked apps lock again after" sub="this long with Utopia in the background" right={<Btn small label={`${relockMin()} min`} a11y="Minutes before locked apps lock again" onPress={() => act(() => setRelockMin([1, 5, 15, 60][([1, 5, 15, 60].indexOf(relockMin()) + 1) % 4]))} />} />
      {apps.map((a) => {
        const id = a.utopia.id, granted = library.granted(id), kb = Math.ceil(JSON.stringify(library.data(id) ?? {}).length / 1024);
        return (
          <View key={id} style={{ gap: s(2) }}>
            <Row left={<Icon icon={a.utopia.icon} color={a.utopia.color} size={36} />} title={a.name} right={unhealthy(id) ? glyph("error-outline", 20, theme.color.danger) : undefined} sub={`${unhealthy(id) ? "keeps failing · " : ""}${(a.utopia.permissions ?? []).join(" · ") || "no permissions"} · ${granted ? "allowed" : "not allowed"} · ${kb} KB`} />
            <Permissions id={id} name={a.name} permissions={a.utopia.permissions ?? []} />
            <Row>
              {unhealthy(id) ? <Btn label="Repair with AI" kind="primary" onPress={() => router.push({ pathname: "/create", params: { base: id, fix: [...new Set(failuresOf(id).map((e) => e.msg))].join("\n") } })} /> : null}
              {granted && a.utopia.permissions?.length ? <Btn label="Revoke" kind="ghost" onPress={() => act(() => library.revoke(id))} /> : null}
              <Btn label="Clear data" a11y={`Clear ${a.name}'s data`} kind="ghost" onPress={() => ask({ title: `Clear ${a.name}'s data?`, note: "Everything you added goes and it starts as new. History keeps a copy.", yes: "Clear data", onYes: () => toast(`Cleared ${a.name}'s data`, resetData(id)) })} />
              <Btn label="Remove" a11y={`Remove ${a.name}`} kind="danger" onPress={() => ask({ title: `Remove ${a.name}?`, note: "The app and its data leave this device.", yes: "Remove", onYes: () => toast(`Removed ${a.name}`, removeApp(id)) })} />
            </Row>
          </View>
        );
      })}
    </Section>
  );
}
