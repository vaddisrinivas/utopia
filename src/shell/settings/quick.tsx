import { useEffect, useState } from "react";
import { Platform } from "react-native";
import { requireOptionalNativeModule } from "expo";
import * as Clipboard from "expo-clipboard";
import { Btn, Field, Muted, Row, Section } from "../../renderer/ui";
import { actions } from "../../../packages/runtime/registry";
import { addQuick, linkOf, onQuick, quick, quickable, removeQuick, runQuick, type Quick } from "../../../packages/device/quick";
import { SHELL, type VoiceAsk } from "../../../packages/device/voice";
import { COMMANDS } from "../commands";
import type { SectionProps } from ".";

import { w } from "../strings/localize";
const pin = requireOptionalNativeModule<{ pin(key: string, label: string, url: string): boolean }>("UtopiaVoice")?.pin;
type Pickable = { title: string; sub: string; ask: VoiceAsk; params: [string, { about: string; enum?: readonly string[]; optional?: true }][] };
/** Every command a button can do, then every app's actions (their first value is said text). */
const pickable = (): Pickable[] => [
  ...COMMANDS.filter(quickable).map((c) => ({ title: c.title, sub: c.about, ask: { do: "run" as const, app: SHELL, action: c.id }, params: Object.entries(c.params ?? {}) })),
  ...actions().map((a) => ({ title: `${a.name} · ${a.appName}`, sub: a.args.map((x) => x.name).join(", "), ask: { do: "run" as const, app: a.app, action: a.action }, params: a.args.slice(0, 1).map((x) => [x.name, { about: x.name, optional: true as const }] as Pickable["params"][number]) })),
];

/** Quick actions (packages/device/quick.ts): the Actions widget's buttons, Android's launcher shortcuts and links that run like a tap. */
export function QuickActions({ say }: SectionProps) {
  const [list, setList] = useState(quick), [q, setQ] = useState(""), [chosen, setChosen] = useState<Pickable | null>(null), [vals, setVals] = useState<Record<string, string>>({});
  useEffect(() => onQuick(() => setList(quick())), []);
  const run = async (x: Quick) => say((await runQuick(x)).text);
  const add = () => {
    if (!chosen) return;
    const first = chosen.params[0]?.[0], app = chosen.ask.app !== SHELL, given = Object.fromEntries(Object.entries(vals).filter(([, v]) => v.trim()));
    addQuick(app ? { ...chosen.ask, ...(first && given[first] && { text: given[first] }) } : { ...chosen.ask, args: given });
    setChosen(null);
    setVals({});
    setQ("");
  };
  const words = q.trim().toLowerCase(), hits = words ? pickable().filter((p) => `${p.title} ${p.sub}`.toLowerCase().includes(words)).slice(0, 8) : [];
  return (
    <Section>
      <Muted>{w(Platform.OS === "android" ? "Buttons for the Quick actions widget, the launcher's long-press and Samsung Routines. A change that takes something away still asks you first." : "Buttons for the Quick actions widget. A change that takes something away still asks you first.")}</Muted>
      {list.map((x) => (
        <Row key={x.key} title={x.label} sub={Object.entries(x.ask.args ?? {}).map(([k, v]) => `${k}: ${v}`).join(", ") || x.ask.text} onPress={() => void run(x)}
          right={<>
            <Btn small kind="ghost" icon="link" a11y={`Copy ${x.label}'s link`} onPress={() => void Clipboard.setStringAsync(linkOf(x)).then(() => say(w("Link copied: it runs this on this device only")))} />
            {pin ? <Btn small kind="ghost" icon="cellphone-arrow-down" a11y={`${x.label} on the home screen`} onPress={() => void pin(x.key, x.label, linkOf(x))} /> : null}
            <Btn small kind="ghost" icon="close" a11y={`Remove ${x.label}`} onPress={() => removeQuick(x.key)} />
          </>} />
      ))}
      {chosen ? (
        <>
          <Row title={chosen.title} sub={chosen.sub} />
          {chosen.params.map(([k, d]) => d.enum
            ? <Row key={k}>{d.enum.map((v) => <Btn key={v} small label={v} kind={vals[k] === v ? "primary" : "ghost"} onPress={() => setVals({ ...vals, [k]: v })} />)}</Row>
            : <Field key={k} placeholder={`${d.about}${d.optional ? " (optional)" : ""}`} value={vals[k] ?? ""} onChangeText={(v) => setVals({ ...vals, [k]: v })} />)}
          <Row><Btn label={w("Add")} kind="primary" onPress={add} /><Btn label={w("Cancel")} kind="ghost" onPress={() => setChosen(null)} /></Row>
        </>
      ) : (
        <>
          <Field placeholder={w("Add: find a command or an app's action")} value={q} onChangeText={setQ} />
          {hits.map((p) => <Row key={`${p.ask.app}/${p.ask.action}`} title={p.title} sub={p.sub} onPress={() => (setChosen(p), setVals({}))} />)}
        </>
      )}
    </Section>
  );
}
