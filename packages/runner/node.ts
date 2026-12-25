// The runner as one of your devices (ADR 0042, 0046): it joins the device ring like any device (asks, a phone approves it in Devices), says it is a `node`
// with a `headless` surface, and drains its own job mailbox. Its device state lives in the runner's data file beside the rest (UTOPIA_STORE): treat that file like a device.
// No new crypto and no new relay endpoint: this only wires devicekeys.ts, jobs.ts and queue.ts together.
import { arch, cpus, hostname, platform, totalmem } from "node:os";
import { confirm, ownCheck, pendMatch, publish, round, type Keep, type Rooms, type State } from "@utopia/sync/devicekeys";
import type { DeviceDescriptor } from "@utopia/runtime/descriptor";
import { mailOf } from "@utopia/sync/jobs";
import { isNostr, nostrIo } from "@utopia/sync/nostr";
import { httpIo } from "@utopia/runtime/session/sync";
import { jobsPass } from "./queue";

const KEY = "utopia:runner:ring";
type Store = Pick<Storage, "getItem" | "setItem">;
const OS = { darwin: "macos", win32: "windows", linux: "linux" } as const;

/** Device state kept in the runner's store (never printed). */
export const nodeKeep = (store: Store): Keep => ({
  get: () => { try { return JSON.parse(store.getItem(KEY) ?? "null") as State | null; } catch { return null; } },
  set: (s) => store.setItem(KEY, JSON.stringify(s)),
});
/** What this machine says it is: a node (runs jobs, no UI), headless, on mains power unless told otherwise. */
export const nodeDescriptor = (name = hostname()): DeviceDescriptor => ({
  id: "local", name, roles: ["node"], surfaces: ["headless"], via: "self", power: "mains", platform: OS[platform() as keyof typeof OS] ?? "linux",
  compute: { cores: cpus().length, memoryMb: Math.round(totalmem() / 1048576) },
  input: [arch()],
});
export const rooms = (relay: string): Rooms => (s) => (isNostr(relay) ? nostrIo(relay, s) : httpIo(relay, s.id, false));

/** `utopia-runner pair <sync code>`: asks to join the ring and says what to approve. Run again after approving to see the second number, then
 * `utopia-runner pair NNN-NNN` with the number your phone shows (ADR 0124). */
export async function pair(store: Store, relay: string, code?: string, name = hostname()): Promise<string> {
  const keep = nodeKeep(store), answer = /^\d{3}-\d{3}$/.test(code ?? "") ? code : undefined;
  if (answer && keep.get()?.pend) confirm(keep, answer);
  const c = (answer ? undefined : code) ?? keep.get()?.code;
  if (!relay || !c) return "Needs a relay (UTOPIA_RELAY) and your sync code: utopia-runner pair <code>";
  const s = await round(keep, c, rooms(relay), name, undefined, true), match = s === "waiting" ? pendMatch(keep.get()!) : "";
  if (match) return `Approved. If your phone shows ${match} too, run: utopia-runner pair ${match} (if it shows no number, update Utopia there first)`;
  return s === "on" ? "Paired: this machine is one of your devices and takes jobs." : s === "waiting" ? `Waiting. On your phone open Settings › Devices and approve "${name}" with code ${ownCheck(keep.get()!)}. Then run this again.` : s === "held" ? "One of your devices removed another. Answer for this machine in Settings › Devices on a device that follows it." : s === "revoked" ? "This machine was removed from your devices." : "Your devices have no device keys yet: turn them on in Settings › Devices first.";
}

/** The runner's job side: follow the ring, publish the descriptor, then one `jobsPass` (drain mailbox, run, reply sealed). `diag` is the queue for /health. */
export function nodeJobs(store: Store, relay: string, log: (l: string) => void = () => undefined, o: Parameters<typeof jobsPass>[3] = {}) {
  const keep = nodeKeep(store), pass = jobsPass(() => { const s = keep.get(); return s?.key && !s.revoked ? s : null; }, () => { const s = keep.get(); return s ? mailOf(relay, s, undefined, 0) : null; }, store, { ...o, log });
  const run = async (now = Date.now()) => {
    const st = keep.get();
    if (!relay || !st) return; // not paired: nothing to do (`pair` first)
    const io = rooms(relay), s = await round(keep, st.code, io, st.name, now, true); // nobody sits here: another of your devices may answer for it
    if (s !== "on") return void log(`[runner] jobs: ${s === "waiting" ? "waiting for approval in Devices" : s === "held" ? "stopped until one of your devices answers in Devices" : "not one of your devices now"}`);
    await publish(keep, io, nodeDescriptor(st.name), now).catch(() => false);
    await mailOf(relay, keep.get()!, undefined, 0).make(); // the box exists before the first job (making it again is harmless)
    await pass.pass(now);
  };
  return { ...pass, run };
}
