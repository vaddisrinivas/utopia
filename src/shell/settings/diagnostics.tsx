import * as Clipboard from "expo-clipboard";
import { useReducer } from "react";
import { Btn, Muted, Row, Section } from "../../renderer/ui";
import { library } from "../../utopia/device";
import { diagnostics, events } from "../../utopia/log";
import type { SectionProps } from "./index";
import { t } from "../strings";

/** The last 300 failures and runs on this device. Copy shares only these lines with app ids, versions and the build: never data or secrets. */
export function Diagnostics({ say }: SectionProps) {
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const list = events().slice(0, 20);
  const copy = async () => (await Clipboard.setStringAsync(diagnostics(library.all().map((p) => ({ id: p.utopia.id, rev: p.utopia.rev })))), say(t("diag.copied")));
  return (
    <Section title={t("diag.title")}>
      <Muted>{t("diag.note")}</Muted>
      {list.length ? null : <Muted>{t("diag.none")}</Muted>}
      {list.map((e) => <Row key={`${e.at}${e.app}${e.msg}`} title={e.msg} sub={`${e.app || "Utopia"} · ${e.kind} · ${new Date(e.at).toLocaleString()}`} />)}
      <Row>
        <Btn label={t("diag.copy")} kind="ghost" onPress={() => void copy()} />
        <Btn label={t("diag.refresh")} kind="ghost" onPress={redraw} />
      </Row>
    </Section>
  );
}
