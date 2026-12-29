// Settings › Quick actions (packages/device/quick.ts; apps/system/quick.utopia.json): the Actions widget's buttons, Android's launcher shortcuts and links that run like a tap.
import { isAndroid } from "@utopia/util/platform";
import { requireOptionalNativeModule } from "expo";
import * as Clipboard from "expo-clipboard";
import { actions } from "@utopia/runtime/registry";
import { addQuick, linkOf, quick, quickable, removeQuick, runQuick } from "@utopia/device/quick";
import { SHELL, type VoiceAsk } from "@utopia/device/voice";
import { toast } from "@utopia/core/ui";
import { ops, provide, system } from "../capabilities";
import { COMMANDS } from "../commands";
import { tell } from "@utopia/util/changes";
import { w } from "../strings/localize";
import { one, lazyApp } from "./kit";
const app = lazyApp("quick");

const pin = requireOptionalNativeModule<{ pin(key: string, label: string, url: string): boolean }>("UtopiaVoice")?.pin;
type Param = { name: string; noOpts: object[]; hasOpts: object[] }; // a nested list of 0 or 1 holds its own `val` (what the form is writing)
type Pickable = { id: string; title: string; sub: string; ask: VoiceAsk; params: Param[] };
const param = (name: string, about: string, enums?: readonly string[], optional = false): Param => ({ name, noOpts: one(!enums, { about: `${about}${optional ? ` (${w("optional")})` : ""}`, val: "" }), hasOpts: one(!!enums, { opts: (enums ?? []).map((v) => ({ label: v, value: v })), val: "" }) });
/** Every command a button can do, then every app's actions (their first value is said text). */
const pickable = (): Pickable[] => [
  ...COMMANDS.filter(quickable).map((c) => ({ id: c.id, title: c.title, sub: c.about, ask: { do: "run" as const, app: SHELL, action: c.id }, params: Object.entries(c.params ?? {}).map(([k, d]) => param(k, d.about, d.enum, d.optional)) })),
  ...actions().map((a) => ({ id: `${a.app}/${a.action}`, title: `${a.name} · ${a.appName}`, sub: a.args.map((x) => x.name).join(", "), ask: { do: "run" as const, app: a.app, action: a.action }, params: a.args.slice(0, 1).map((x) => param(x.name, x.name, undefined, true)) })),
];
const find = (id: string) => pickable().find((p) => p.id === id);

provide("quick", "The quick actions (buttons), and everything a new one can do", () => ({
  list: quick().map((x) => ({ key: x.key, label: x.label, sub: Object.entries(x.ask.args ?? {}).map(([k, v]) => `${k}: ${v}`).join(", ") || x.ask.text || "", pin: one(!!pin, { key: x.key, pinLabel: w("Put {name} on the home screen", { name: x.label }) }), copyLabel: w("Copy the link of {name}", { name: x.label }), removeLabel: w("Remove {name}", { name: x.label }) })),
  hint: isAndroid() ? w("Buttons for the Quick actions widget, the launcher's long-press and Samsung Routines. A change that takes something away still asks you first.") : w("Buttons for the Quick actions widget. A change that takes something away still asks you first."),
  pickable: pickable().map(({ id, title, sub, params }) => ({ id, title, sub, params })),
}));
ops("quick", {
  run: ["Run a quick action", "key:string", async (a) => { const x = quick().find((q) => q.key === a.key); if (x) toast((await runQuick(x)).text); }],
  copy: ["Copy a quick action's link: it runs this on this device only", "key:string", async (a) => { const x = quick().find((q) => q.key === a.key); if (x) { toast((await Clipboard.setStringAsync(linkOf(x))) === false ? w("Couldn't copy the link") : w("Link copied: it runs this on this device only")); } }],
  pin: ["Put a quick action on the home screen", "key:string", (a) => { const x = quick().find((q) => q.key === a.key); if (x && pin) void pin(x.key, x.label, linkOf(x)); }],
  remove: ["Remove a quick action; its toast has Undo", "key:string", (a) => { const undo = removeQuick(String(a.key)); toast(w("Removed"), () => (undo(), tell())); }],
  add: ["Add the picked command or action, with the values given", "id:string vals:any", (a) => {
    const chosen = find(String(a.id));
    if (!chosen) return;
    const got = (Array.isArray(a.vals) ? a.vals : []) as { name: string; noOpts?: { val?: string }[]; hasOpts?: { val?: string }[] }[], vals = got.map((v) => ({ name: v.name, val: v.noOpts?.[0]?.val ?? v.hasOpts?.[0]?.val })), given = Object.fromEntries(vals.filter((v) => String(v.val ?? "").trim()).map((v) => [v.name, String(v.val)])), first = chosen.params[0]?.name;
    addQuick(chosen.ask.app !== SHELL ? { ...chosen.ask, ...(first && given[first] && { text: given[first] }) } : { ...chosen.ask, args: given });
  }],
});
export const quickApp = system("quick", app);
