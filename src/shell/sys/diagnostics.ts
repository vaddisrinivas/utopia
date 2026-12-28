import * as Clipboard from "expo-clipboard";
import { toast } from "@utopia/core/ui";
import { auto, crashes, destination, forget, report as crashReport, send } from "@utopia/device/crash";
import { about } from "@utopia/net/build";
import { library } from "@utopia/device/device";
import { CONTRACTS } from "@utopia/runtime/contracts.gen";
import { diagnostics as report, events } from "@utopia/device/log";
import { saveDiagnostics } from "@utopia/device/diagFile";
import "./nav";
import { command } from "../commands";
import { ops, provide, system } from "../capabilities";

import { w } from "../strings/localize";
import { locale } from "../strings";
import { one, lazyApp } from "./kit";
const app = lazyApp("diagnostics");
let open = ""; // the crash report being read
const run = async (id: string, p?: Record<string, unknown>) => {
  const r = await command(id, p);
  if (!r.ok) throw new Error(r.text);
};

/**
 * Settings › Diagnostics: the last failures and runs on this device (Copy shares only these lines with app ids, versions and the build:
 * never data or secrets), and crash reports, scrubbed and grouped: open one to read exactly what would be sent; it goes only on Send,
 * or by itself if you turned that on.
 */
provide("diagnostics", "The last failures and runs, this build's contracts and custom rules, and the crash reports with the open one", () => {
    const list = events().slice(0, 20).map((e) => ({ msg: e.msg, sub: `${e.app || "Utopia"} · ${e.kind} · ${new Date(e.at).toLocaleString(locale())}` }));
    const found = crashes(), to = destination();
    return {
      list, none: one(!list.length, {}), contracts: CONTRACTS.map(([id, v]) => ({ line: `${id} ${v}` })),
      custom: (b => (b ? [{ text: w("Custom build: {name}", { name: b.name }) }, ...b.lines.map((text) => ({ text }))] : []))(about()), // what this build allows (build.ts); empty for a stock build
      crashNote: to ? w(to.kind === "endpoint" ? "Kept on this device. Nothing is sent until you tap Send (sealed so only the maker can read it). Tap a report to see every word that would go." : "Kept on this device. Nothing is sent until you tap Send. Tap a report to see every word that would go.") : w("Kept on this device. This app has nowhere to send them, so nothing ever leaves."),
      auto: one(to?.kind === "endpoint", { on: auto() }),
      calm: one(!found.length, {}),
      crashes: found.map((x) => ({
        id: x.id, title: `${x.name}: ${x.msg}`, sub: `${x.count}× · ${new Date(x.last).toLocaleString(locale())}${x.sent ? ` · ${w("sent")}` : ""}`, label: w("Crash report {name}", { name: x.name }),
        open: one(open === x.id, { id: x.id, report: crashReport(x), send: one(to, { id: x.id, label: x.sent ? w("Send again") : w("Send") }) }),
      })),
      many: one(found.length > 1, {}),
    };
}, { reset: () => void (open = "") });
ops("diagnostics", {
  copy: ["Copy the diagnostics: app ids, versions and the build, never data or secrets", "", () => Clipboard.setStringAsync(report(library.all().map((p) => ({ id: p.utopia.id, rev: p.utopia.rev }))))],
  save: ["Save the diagnostics as a file with no content in it, to share by hand", "", () => saveDiagnostics(library.all().map((p) => ({ id: p.utopia.id, rev: p.utopia.rev })))],
  refresh: ["Read the lists again", "", () => toast(w("Up to date"))],
  read: ["Open or close one crash report to read what would be sent", "id:string", (a) => void (open = open === a.id ? "" : String(a.id))],
  auto: ["Turn automatic sending of crash reports on or off", "", () => run("crash_auto_send", { on: !auto() })],
  send: ["Send one crash report", "id:string", async (a) => {
    const x = crashes().find((c) => c.id === a.id);
    if (!x) return;
    await send(x);
    toast(destination()?.kind === "endpoint" ? w("Report sent") : w("Opened, ready to send"));
  }],
  forget: ["Forget one crash report", "id:string", (a) => forget(String(a.id))],
  forgetAll: ["Forget every crash report", "", () => run("forget_crashes")],
});
export const diagnostics = system("diagnostics", app);
