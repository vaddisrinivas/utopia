// The device features of ADR 0154. Start-up holds only each op's permission: the code (deviceRun.ts, then one file per feature) loads the first time an app uses one.
import { onRemoved } from "@utopia/util/removed";
import { log } from "@utopia/net/log";
import { defineNative, type Call } from "./registry";

defineNative("arStart", { permission: "ar" }); // it runs in the AR part (ADR 0208)
const run = async (c: Call) => (await import("./deviceRun")).run(c);
for (const [permission, kinds] of [
  ["notify", "liveStart liveUpdate liveEnd alarmSet alarmCancel"], ["location", "trackStart trackRoute trackStop"], ["health", "healthWrite"],
  ["web", "mapRegionAdd mapRegions mapRegionRemove packInstall packList packRead packRemove"], ["files", "docOpen"], [null, "visionAsk graphLayout"],
  ["microphone", "transcribe"], ["contacts", "contactsExport contactsImport contactsMerge"], ["nfc", "nfcWrite"],
] as const) for (const k of kinds.split(" ")) defineNative(k, { permission, run });
onRemoved((app) => void import("./deviceRun").then((m) => m.forget(app)).catch((e) => log(app, "action", `device features of a removed app: ${String(e)}`)));
