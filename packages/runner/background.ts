import { Platform } from "react-native";
import { runInBackground } from "./flows";
import { log } from "../../src/utopia/log";
import { openStorage } from "../../src/utopia/storage";

/**
 * Runs while Utopia is closed, phones only: apps' schedules, workflows' time (and other outside) rules and an automatic backup that is due, when the system wakes Utopia.
 * Asks for every 15 minutes: Android runs it at least that far apart; iOS when it chooses, never after Utopia is swiped away. Web, Mac and
 * Windows catch up on open (schedule.ts). Imported at the top of the root layout, so the task is defined before the system calls it.
 */
export const TASK = "utopia-background";
type Native = {
  TM: { defineTask: (name: string, run: () => Promise<number>) => void };
  BT: { registerTaskAsync: (name: string, o: { minimumInterval: number }) => Promise<void>; BackgroundTaskResult: { Success: number; Failed: number } };
};

/** The task body: saved data first (the web loads it; phones read it as is), then one check of everything due. True when it ran. */
export async function backgroundRun(now = Date.now()) {
  try {
    await openStorage();
    await import("../../src/utopia/modes").then((m) => m.catchUpFocus()).catch(() => undefined); // an iPhone Focus that changed while closed (modes.ts); also registers the OS triggers (osModes.ts)
    await runInBackground(now);
    await import("../../src/utopia/backups").then((b) => b.autoBackup(now)).catch(() => undefined); // a backup that can't run doesn't fail the rest (autoBackup notes why)
    return true;
  } catch (e) {
    log("", "workflow", `a background run failed: ${String(e)}`);
    return false;
  }
}

const native = (): Native | null => {
  if (Platform.OS === "web") return null;
  try {
    return { TM: require("expo-task-manager"), BT: require("expo-background-task") };
  } catch {
    return null; // an older build without them: catch-up on open only
  }
};

const n = native();
if (n) {
  n.TM.defineTask(TASK, async () => ((await backgroundRun()) ? n.BT.BackgroundTaskResult.Success : n.BT.BackgroundTaskResult.Failed));
  n.BT.registerTaskAsync(TASK, { minimumInterval: 15 }).catch(() => undefined); // kept across launches; registering again replaces it
}
