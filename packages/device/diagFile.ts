import { Platform } from "react-native";
import { localDay } from "@utopia/util/date";
import { sendFile } from "@utopia/sync/files";
import { storageState } from "@utopia/sync/persist";
import { bundle } from "./log";

/** Settings › Diagnostics › Save: the redacted bundle (log.ts `bundle`) as one JSON file the person sends by hand. Nothing is uploaded. */
export async function saveDiagnostics(apps: { id: string; rev?: string }[], now = new Date()) {
  const { used, quota } = await storageState();
  return sendFile(`utopia-diagnostics-${localDay(+now)}.json`, JSON.stringify(bundle({ apps, device: Platform.OS, storage: { used, quota }, now: +now }), null, 2), "application/json", "Utopia diagnostics");
}
