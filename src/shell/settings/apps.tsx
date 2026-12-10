import { router } from "expo-router";
import { useEffect, useReducer } from "react";
import { View } from "react-native";
import { glyph } from "../../renderer/kit";
import { theme } from "../../renderer/theme";
import { Btn, Icon, Muted, Row, Section, toast, useAsk } from "../../renderer/ui";
import { library } from "../../utopia/device";
import { failuresOf, unhealthy } from "../../utopia/log";
import { listen, removeApp, resetData } from "../undo";
import { t } from "../strings";

const s = theme.space;

/** Every installed app: how much it keeps, repair, clear or remove (each clear or remove asks first, then offers Undo). What it may use is under Privacy. */
export function Apps() {
  const [, redraw] = useReducer((n: number) => n + 1, 0), [asking, ask] = useAsk();
  useEffect(() => listen(redraw), []);
  const apps = library.all();
  return (
    <Section title={t("apps.title")}>
      {asking}
      {apps.length ? null : <Muted>No apps installed.</Muted>}
      {apps.map((a) => {
        const id = a.utopia.id, kb = Math.ceil(JSON.stringify(library.data(id) ?? {}).length / 1024);
        return (
          <View key={id} style={{ gap: s(2) }}>
            <Row left={<Icon icon={a.utopia.icon} color={a.utopia.color} size={36} />} title={a.name} right={unhealthy(id) ? glyph("error-outline", 20, theme.color.danger) : undefined} sub={`${unhealthy(id) ? "keeps failing · " : ""}${kb} KB`} />
            <Row>
              {unhealthy(id) ? <Btn label="Repair with AI" kind="primary" onPress={() => router.push({ pathname: "/create", params: { base: id, fix: [...new Set(failuresOf(id).map((e) => e.msg))].join("\n") } })} /> : null}
              <Btn label="Clear data" a11y={`Clear ${a.name}'s data`} kind="ghost" onPress={() => ask({ title: `Clear ${a.name}'s data?`, note: "Everything you added goes and it starts as new. History keeps a copy.", yes: "Clear data", onYes: () => toast(`Cleared ${a.name}'s data`, resetData(id)) })} />
              <Btn label="Remove" a11y={`Remove ${a.name}`} kind="danger" onPress={() => ask({ title: `Remove ${a.name}?`, note: "The app and its data leave this device.", yes: "Remove", onYes: () => toast(`Removed ${a.name}`, removeApp(id)) })} />
            </Row>
          </View>
        );
      })}
    </Section>
  );
}
