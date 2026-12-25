import * as Clipboard from "expo-clipboard";
import { toast } from "@utopia/core/ui";
import { diagnose, type Diagnosis, type Seen } from "@utopia/device/doctor";
import { ops, provide, system } from "../capabilities";
import { said } from "../strings/localize";
import { w } from "../strings/localize";
import { lazyApp } from "./kit";
const app = lazyApp("doctor");
let seen: Seen | null = null; // the last refused open/add/join on this device, kept in memory only

/** Called by a road in (file, address, paste, link) when it refuses something: `/doctor` then explains it. */
export const refused = (s: Seen) => void (seen = s);
const lastDiagnosis = (): Diagnosis | null => (seen ? diagnose(seen) : null);
const LABEL: Record<string, string> = { "retry-direct": "Copy the direct file address", copy: "Save a copy of what I read" };

/** `/doctor`: what the last refused open saw, the rule that refused it and a button per fix that applies. Nothing is uploaded. */
provide("doctor", "What the last refused open saw, the rule that refused it, and the fixes that apply", () => {
  const d = lastDiagnosis();
  return { none: d ? [] : [{}], some: d ? [{ saw: said(d.saw, false), rule: said(d.rule, false) }] : [], fixes: (d?.fixes ?? []).map((id) => ({ id, label: w(LABEL[id]) })) };
});
ops("doctor", {
  fix: ["Run one fix: copy what was read, or the direct address to retry", "id:string", async (a) => {
    const d = lastDiagnosis();
    if (!d || !seen) return;
    const text = a.id === "copy" ? (seen.text ?? "") : a.id === "retry-direct" ? d.link : undefined;
    if (text === undefined) return;
    await Clipboard.setStringAsync(text);
    toast(w("Copied"));
  }],
  clear: ["Forget the last refused open", "", () => void (seen = null)],
});
export const doctor = system("doctor", app);
