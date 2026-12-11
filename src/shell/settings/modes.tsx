import { useEffect, useState } from "react";
import { Platform, View } from "react-native";
import { theme } from "../../renderer/theme";
import { Btn, Field, Muted, Row, Section } from "../../renderer/ui";
import { library } from "../../utopia/device";
import { activeMode, modes, onMode, type Mode } from "../../utopia/modes";
import { command } from "../commands";
import type { SectionProps } from ".";

const { space: s } = theme;
const TRIGGERS = [["time", "At a time (HH:MM)"], ["wifi", "On a Wi-Fi network"], ["bluetooth", "With a Bluetooth device"], ["charging", "While charging"], ["focus", Platform.OS === "ios" ? "With a Focus (dnd, on)" : "With Do Not Disturb (dnd, priority, alarms, on)"]] as const;
const sum = (m: Mode) => [m.apps?.length ? `${m.apps.length} apps` : "all apps", m.quiet && "quiet", m.theme, m.enter?.length && `${m.enter.length} on enter`, m.exit?.length && `${m.exit.length} on exit`].filter(Boolean).join(" · ");

/** Modes (modes.ts): switch one on or off, make one, and add a rule that switches it by itself. Every change is a command (commands.ts). */
export function Modes({ say }: SectionProps) {
  const [, redraw] = useState(0), [open, setOpen] = useState(""), [form, setForm] = useState<Record<string, string>>({});
  useEffect(() => onMode(() => redraw((n) => n + 1)), []);
  const run = async (id: string, p: Record<string, unknown>) => say((await command(id, p)).text);
  const on = activeMode()?.id, edit = (k: string) => (v: string) => setForm((f) => ({ ...f, [k]: v }));
  const names = (ids?: string[]) => (ids ?? []).map((id) => library.get(id)?.name ?? id).join(", ");
  const start = (m?: Mode) => (setOpen(m?.id ?? "new"), setForm(m ? { name: m.name, apps: names(m.apps), theme: m.theme ?? "", enter: (m.enter ?? []).map((x) => [x.do, ...Object.values(x.with ?? {})].join(" ")).join("; "), exit: (m.exit ?? []).map((x) => [x.do, ...Object.values(x.with ?? {})].join(" ")).join("; "), quiet: m.quiet ? "on" : "", is: "", when: "time" } : { name: "", when: "time" }));
  return (
    <Section title="Modes">
      <Muted>A mode changes which apps home shows, holds back other apps' notifications, sets a theme and runs commands as it starts and ends. Switch one by hand, by voice (“Run Switch a mode on in Utopia”), or by a rule.</Muted>
      {modes().map((m) => (
        <View key={m.id}>
          <Row title={`${m.icon ?? ""} ${m.name}`.trim()} sub={sum(m)} on={on === m.id}
            right={<Btn small label={on === m.id ? "Turn off" : "Turn on"} kind={on === m.id ? "primary" : "ghost"} onPress={() => void run(on === m.id ? "leave_mode" : "enter_mode", { mode: m.id })} />} onPress={() => (open === m.id ? setOpen("") : start(m))} expanded={open === m.id} />
          {open === m.id && <Edit m={m} form={form} edit={edit} run={run} done={() => setOpen("")} />}
        </View>
      ))}
      {open === "new" ? <Edit form={form} edit={edit} run={run} done={() => setOpen("")} /> : <Btn label="New mode" onPress={() => start()} />}
    </Section>
  );
}

function Edit({ m, form, edit, run, done }: { m?: Mode; form: Record<string, string>; edit: (k: string) => (v: string) => void; run: (id: string, p: Record<string, unknown>) => Promise<void>; done: () => void }) {
  const save = () => void run("make_mode", { name: form.name, apps: form.apps ?? "", quiet: form.quiet === "on", ...(form.theme && { theme: form.theme }), enter: form.enter ?? "", exit: form.exit ?? "" }).then(done);
  return (
    <View style={{ gap: s(2), paddingVertical: s(2) }}>
      {!m && <Field value={form.name} onChangeText={edit("name")} placeholder="Name" accessibilityLabel="Mode name" />}
      <Field value={form.apps} onChangeText={edit("apps")} placeholder="Apps home shows, comma-separated (empty: all)" accessibilityLabel="Apps home shows" />
      <Row title="Quiet" sub="Hold back notifications of apps not listed" right={<Btn small label={form.quiet === "on" ? "On" : "Off"} kind={form.quiet === "on" ? "primary" : "ghost"} onPress={() => edit("quiet")(form.quiet === "on" ? "" : "on")} />} />
      <Row>{["", "light", "dark", "system"].map((t) => <Btn small key={t} label={t || "Theme as is"} kind={form.theme === t ? "primary" : "ghost"} onPress={() => edit("theme")(t)} />)}</Row>
      <Field value={form.enter} onChangeText={edit("enter")} placeholder="On enter: set_accent green; sync_now" accessibilityLabel="Commands on enter" />
      <Field value={form.exit} onChangeText={edit("exit")} placeholder="On exit: commands" accessibilityLabel="Commands on exit" />
      <Btn kind="primary" label="Save" disabled={!form.name?.trim()} onPress={save} />
      {m && (
        <>
          <Row title="Switch it by itself" sub="A rule in Workflows" />
          <Row>{TRIGGERS.map(([k, l]) => <Btn small key={k} label={l} kind={form.when === k ? "primary" : "ghost"} onPress={() => edit("when")(k)} />)}</Row>
          {form.when !== "charging" && <Field value={form.is} onChangeText={edit("is")} placeholder={form.when === "time" ? "08:00" : form.when === "focus" ? "on" : "Its name"} accessibilityLabel="Trigger value" />}
          <Row>
            <Btn small label="Turn on then" onPress={() => void run("mode_trigger", { mode: m.id, when: form.when, is: form.is })} />
            <Btn small label="Turn off then" onPress={() => void run("mode_trigger", { mode: m.id, when: form.when, is: form.is, off: true })} />
            <Btn small kind="danger" label="Delete mode" onPress={() => void run("delete_mode", { mode: m.id }).then(done)} />
          </Row>
        </>
      )}
    </View>
  );
}
