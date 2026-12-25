// Settings › Modes (packages/device/modes.ts; apps/system/modes.utopia.json): switch one on or off, make one, and add a rule that switches it by itself. Every change is a command (commands.ts).
import { Platform } from "react-native";
import { library } from "@utopia/device/device";
import { activeMode, modes, type Mode } from "@utopia/device/modes";
import { toast } from "@utopia/core/ui";
import { allowCars, carsAllowed } from "@utopia/native/car";
import { ops, provide, system } from "../capabilities";
import { command } from "../commands";
import { w } from "../strings/localize";
import { one, lazyApp } from "./kit";
const app = lazyApp("modes");

let open = ""; // the mode whose form is open ("new": the form for a new one)
const triggers = () => ([["time", w("At a time (HH:MM)"), "08:00"], ["wifi", w("On a Wi-Fi network"), w("Its name")], ["bluetooth", w("With a Bluetooth device"), w("Its name")], ["charging", w("While charging"), ""], ["focus", Platform.OS === "ios" ? w("With a Focus (dnd, on)") : w("With Do Not Disturb (dnd, priority, alarms, on)"), "on"]] as const).map(([id, label, hint]) => ({ id, value: id, label, hint }));
const sum = (m: Mode) => [m.apps?.length ? w("{length} apps", { length: m.apps.length }) : w("all apps"), m.quiet && "quiet", m.theme, m.enter?.length && w("{length} on enter", { length: m.enter.length }), m.exit?.length && w("{length} on exit", { length: m.exit.length })].filter(Boolean).join(" · ");
const steps = (x?: Mode["enter"]) => (x ?? []).map((s) => [s.do, ...Object.values(s.with ?? {})].join(" ")).join("; ");
const names = (ids?: string[]) => (ids ?? []).map((id) => library.get(id)?.name ?? id).join(", ");
const say = async (id: string, p: Record<string, unknown>) => toast((await command(id, p)).text);

provide("modes", "Modes with what each does, the one on now, and the form that is open", () => {
  const on = activeMode()?.id, cars = carsAllowed(), edit = (isNew: boolean) => ({ isNew: one(isNew), isOld: one(!isNew) });
  return {
    list: modes().map((m) => ({
      id: m.id, title: `${m.icon ?? ""} ${m.name}`.trim(), sub: sum(m), on: m.id === on, cmd: m.id === on ? "leave_mode" : "enter_mode", toggle: m.id === on ? w("Turn off") : w("Turn on"), toggleKind: m.id === on ? "primary" : "default",
      name: m.name, apps: names(m.apps), theme: m.theme ?? "as is", enter: steps(m.enter), exit: steps(m.exit), quiet: m.quiet ? "on" : "", edit: one(open === m.id, edit(false)),
    })),
    newEdit: one(open === "new", edit(true)), newBtn: one(open !== "new"), triggers: triggers(),
    cars: one(cars !== undefined, { on: cars, state: cars ? w("On") : w("Off"), kind: cars ? "primary" : "default" }),
  };
});
ops("modes", {
  open: ["Open a mode's form, or close it when it is open (\"new\": the form for a new mode)", "id:string", (a) => void (open = open === String(a.id) ? "" : String(a.id))],
  run: ["Turn a mode on or off", "cmd:string mode:string", (a) => say(String(a.cmd), { mode: a.mode })],
  save: ["Make a mode, or change one, from its form", "name:string apps:string quiet:string theme:string enter:string exit:string", async (a) => {
    await say("make_mode", { name: a.name, apps: a.apps ?? "", quiet: a.quiet === "on", ...(a.theme && a.theme !== "as is" ? { theme: a.theme } : {}), enter: a.enter ?? "", exit: a.exit ?? "" });
    open = "";
  }],
  trigger: ["Add a rule in Workflows that switches a mode on or off by itself", "mode:string when:string is:string off?:boolean", (a) => say("mode_trigger", { mode: a.mode, when: a.when, is: a.is, ...(a.off ? { off: true } : {}) })],
  cars: ["Let a car show Utopia, or stop it", "on:boolean", (a) => void allowCars(a.on === true)],
  remove: ["Delete a mode", "mode:string", async (a) => { await say("delete_mode", { mode: a.mode }); open = ""; }],
});
export const modesApp = system("modes", app);
