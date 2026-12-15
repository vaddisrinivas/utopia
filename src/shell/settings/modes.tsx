import { useEffect, useState } from "react";
import { Platform, View } from "react-native";
import { theme } from "../../renderer/theme";
import { Btn, Field, Muted, Row, Section } from "../../renderer/ui";
import { library } from "../../../packages/device/device";
import { activeMode, modes, onMode, type Mode } from "../../../packages/device/modes";
import { command } from "../commands";
import type { SectionProps } from ".";

import { w } from "../strings/localize";
const { space: s } = theme;
const triggers = () => [["time", w("At a time (HH:MM)")], ["wifi", w("On a Wi-Fi network")], ["bluetooth", w("With a Bluetooth device")], ["charging", w("While charging")], ["focus", Platform.OS === "ios" ? w("With a Focus (dnd, on)") : w("With Do Not Disturb (dnd, priority, alarms, on)")]] as const;
const sum = (m: Mode) => [m.apps?.length ? w("{length} apps", { length: m.apps.length }) : w("all apps"), m.quiet && "quiet", m.theme, m.enter?.length && w("{length} on enter", { length: m.enter.length }), m.exit?.length && w("{length} on exit", { length: m.exit.length })].filter(Boolean).join(" · ");

/** Modes (modes.ts): switch one on or off, make one, and add a rule that switches it by itself. Every change is a command (commands.ts). */
export function Modes({ say }: SectionProps) {
  const [, redraw] = useState(0), [open, setOpen] = useState(""), [form, setForm] = useState<Record<string, string>>({});
  useEffect(() => onMode(() => redraw((n) => n + 1)), []);
  const run = async (id: string, p: Record<string, unknown>) => say((await command(id, p)).text);
  const on = activeMode()?.id, edit = (k: string) => (v: string) => setForm((f) => ({ ...f, [k]: v }));
  const names = (ids?: string[]) => (ids ?? []).map((id) => library.get(id)?.name ?? id).join(", ");
  const start = (m?: Mode) => (setOpen(m?.id ?? "new"), setForm(m ? { name: m.name, apps: names(m.apps), theme: m.theme ?? "", enter: (m.enter ?? []).map((x) => [x.do, ...Object.values(x.with ?? {})].join(" ")).join("; "), exit: (m.exit ?? []).map((x) => [x.do, ...Object.values(x.with ?? {})].join(" ")).join("; "), quiet: m.quiet ? "on" : "", is: "", when: "time" } : { name: "", when: "time" }));
  return (
    <Section>
      <Muted>{w("A mode changes which apps home shows, holds back other apps' notifications, sets a theme and runs commands as it starts and ends. Switch one by hand, by voice (“Run Switch a mode on in Utopia”), or by a rule.")}</Muted>
      {modes().map((m) => (
        <View key={m.id}>
          <Row title={`${m.icon ?? ""} ${m.name}`.trim()} sub={sum(m)} on={on === m.id}
            side={<Btn small label={on === m.id ? w("Turn off") : w("Turn on")} kind={on === m.id ? "primary" : "ghost"} onPress={() => void run(on === m.id ? "leave_mode" : "enter_mode", { mode: m.id })} />} onPress={() => (open === m.id ? setOpen("") : start(m))} expanded={open === m.id} />
          {open === m.id && <Edit m={m} form={form} edit={edit} run={run} done={() => setOpen("")} />}
        </View>
      ))}
      {open === "new" ? <Edit form={form} edit={edit} run={run} done={() => setOpen("")} /> : <Btn label={w("New mode")} onPress={() => start()} />}
    </Section>
  );
}

function Edit({ m, form, edit, run, done }: { m?: Mode; form: Record<string, string>; edit: (k: string) => (v: string) => void; run: (id: string, p: Record<string, unknown>) => Promise<void>; done: () => void }) {
  const save = () => void run("make_mode", { name: form.name, apps: form.apps ?? "", quiet: form.quiet === "on", ...(form.theme && { theme: form.theme }), enter: form.enter ?? "", exit: form.exit ?? "" }).then(done);
  return (
    <View style={{ gap: s(2), paddingVertical: s(2) }}>
      {!m && <Field value={form.name} onChangeText={edit("name")} placeholder={w("Name")} accessibilityLabel={w("Mode name")} />}
      <Field value={form.apps} onChangeText={edit("apps")} placeholder={w("Apps home shows, comma-separated (empty: all)")} accessibilityLabel={w("Apps home shows")} />
      <Row title={w("Quiet")} sub={w("Hold back notifications of apps not listed")} right={<Btn small label={form.quiet === "on" ? "On" : w("Off")} kind={form.quiet === "on" ? "primary" : "ghost"} onPress={() => edit("quiet")(form.quiet === "on" ? "" : "on")} />} />
      <Row>{["", "light", "dark", "system"].map((t) => <Btn small key={t} label={t || w("Theme as is")} kind={form.theme === t ? "primary" : "ghost"} onPress={() => edit("theme")(t)} />)}</Row>
      <Field value={form.enter} onChangeText={edit("enter")} placeholder={w("On enter: set_accent green; sync_now")} accessibilityLabel={w("Commands on enter")} />
      <Field value={form.exit} onChangeText={edit("exit")} placeholder={w("On exit: commands")} accessibilityLabel={w("Commands on exit")} />
      <Btn kind="primary" label={w("Save")} disabled={!form.name?.trim()} onPress={save} />
      {m && (
        <>
          <Row title={w("Switch it by itself")} sub={w("A rule in Workflows")} />
          <Row>{triggers().map(([k, l]) => <Btn small key={k} label={l} kind={form.when === k ? "primary" : "ghost"} onPress={() => edit("when")(k)} />)}</Row>
          {form.when !== "charging" && <Field value={form.is} onChangeText={edit("is")} placeholder={form.when === "time" ? "08:00" : form.when === "focus" ? "on" : w("Its name")} accessibilityLabel={w("Trigger value")} />}
          <Row>
            <Btn small label={w("Turn on then")} onPress={() => void run("mode_trigger", { mode: m.id, when: form.when, is: form.is })} />
            <Btn small label={w("Turn off then")} onPress={() => void run("mode_trigger", { mode: m.id, when: form.when, is: form.is, off: true })} />
            <Btn small kind="danger" label={w("Delete mode")} onPress={() => void run("delete_mode", { mode: m.id }).then(done)} />
          </Row>
        </>
      )}
    </View>
  );
}
