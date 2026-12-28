import { woke } from "@utopia/util/wake";
import { heldBy } from "@utopia/net/rules";
import { shut, unanswered } from "@utopia/util/floor";
import { Platform } from "react-native";
import { checkToEnd, runSchedules } from "./flows";
import { log } from "@utopia/net/log";
import { openStorage } from "@utopia/sync/storage";

/**
 * Runs while Utopia is closed, phones only: apps' schedules, workflows' time (and other outside) rules and an automatic backup that is due, when the system wakes Utopia.
 * Asks for every 15 minutes: Android runs it at least that far apart; iOS when it chooses, only while Utopia is left open in the background. Web, Mac and
 * Windows catch up on open (schedule.ts). Imported at the top of the root layout, which the entry (index.js) loads with or without a screen, so the task is defined before the system calls it.
 */
export const TASK = "utopia-background";
type Native = {
  TM: { defineTask: (name: string, run: () => Promise<number>) => void };
  BT: { registerTaskAsync: (name: string, o: { minimumInterval: number }) => Promise<void>; BackgroundTaskResult: { Success: number; Failed: number } };
};

/** Waits for `p`, `seconds` at most. The timer goes when `p` is done: a runner started for one pass would stay up until it rang. */
function atMost(seconds: number, p: Promise<unknown>) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([p, new Promise<void>((ok) => { timer = setTimeout(ok, seconds * 1000); })]).finally(() => clearTimeout(timer));
}

/** The task body: saved data first (the web loads it; phones read it as is), then each part in turn. True when it ran to its end. */
export async function backgroundRun(now = Date.now()) {
  try {
    await openStorage();
    if (heldBy() || shut() || unanswered()) return true; // a held device, code older than its data, a first start still waiting or one still asking about earlier keys runs nothing and reminds of nothing
    const going = new Map<string, Promise<unknown>>();
    let ok = true;
    /** One part: a failure is noted; past its seconds the next one starts and this one goes on beside it, so a call that never returns holds up nothing. */
    const part = (name: string, seconds: number, go: () => Promise<unknown>) => {
      const p = Promise.resolve().then(go).catch((e: unknown) => (log("", "workflow", `background run, ${name}: ${String(e)}`), (ok = false))).finally(() => going.delete(name));
      going.set(name, p);
      return atMost(seconds, p);
    };
    // The system may give only about 30 s: what must not be missed first, and limits that let every part start in that time.
    await part("reminders", 5, woke); // they top the OS's list up
    await part("backup", 5, () => import("@utopia/device/backups").then((b) => b.autoBackup(now))); // only when one is due
    await part("focus", 3, () => import("@utopia/device/modes").then((m) => m.catchUpFocus())); // an iPhone Focus that changed while closed (modes.ts); also registers the OS triggers (osModes.ts)
    await part("schedules", 7, () => runSchedules(now));
    await part("workflows", 120, () => checkToEnd(now));
    await atMost(120, Promise.all(going.values())); // the system may stop what still runs once this returns
    if (going.size) log("", "workflow", `background run, never ended: ${[...going.keys()].join(", ")}`);
    return ok && !going.size;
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
  n.BT.registerTaskAsync(TASK, { minimumInterval: 15 }).catch((e: unknown) => log("", "workflow", `background runs not registered: ${String(e)}`)); // kept across launches; registering again replaces it
}
