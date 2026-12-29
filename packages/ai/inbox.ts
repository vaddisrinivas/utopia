import { shortId } from "@utopia/util/id";
// The approval inbox (RELEASE-2.7 §16, ADR 0065): a step an agent may not take unattended (send, delete, pay, share, publish) waits here for a person's
// tap instead of failing. Approve runs it once, as the person's own yes; reject drops it. Per device, newest first, the last 100 and any still waiting, args kept as given.
import { audit, type Entry } from "@utopia/runtime/safety";
import { ls } from "@utopia/util/store";

export type Held = { id: string; who: string; cap: string; args: unknown; at: number; status: "waiting" | "done" | "failed" | "rejected"; text?: string };
const KEY = "utopia:approvals", MAX = 100;
const read = (): Held[] => { try { return JSON.parse(ls().getItem(KEY) ?? "[]") ?? []; } catch { return []; } };
const write = (l: Held[]) => { try { ls().setItem(KEY, JSON.stringify(l.filter((h, i) => i < MAX || h.status === "waiting"))); } catch { /* a full store only loses the list */ } };

const running = new Set<string>(); // approved and not finished: a second tap must not send or pay again

export const inbox = {
  all: read,
  waiting: () => read().filter((h) => h.status === "waiting"),
  /** Put a step on hold; the same step (who, cap, args) already waiting is not added twice. */
  hold: (who: string, cap: string, args: unknown, now = Date.now()): Held => {
    const same = read().find((h) => h.status === "waiting" && h.who === who && h.cap === cap && JSON.stringify(h.args) === JSON.stringify(args));
    if (same) return same;
    const h: Held = { id: `h${now.toString(36)}${shortId(4)}`, who, cap, args, at: now, status: "waiting" };
    write([h, ...read()]);
    return h;
  },
  /** The person said yes: run it now through `run` (which keeps a version first and returns its undo point). Recorded in the audit trail for the agent that asked. */
  approve: async (id: string, run: (h: Held) => Promise<{ ok: boolean; text: string; undo?: Entry["undo"] }>): Promise<Held | null> => {
    const h = read().find((x) => x.id === id && x.status === "waiting");
    if (!h || running.has(id)) return null;
    running.add(id);
    const r = await run(h).catch((e) => ({ ok: false, text: String(e), undo: undefined })).finally(() => running.delete(id));
    const done: Held = { ...h, status: r.ok ? "done" : "failed", text: r.text };
    write(read().map((x) => (x.id === id ? done : x)));
    audit({ who: h.who, cap: h.cap, ok: r.ok, ...(r.ok && r.undo && { undo: r.undo }), ...(!r.ok && { why: r.text }) });
    return done;
  },
  reject: (id: string): boolean => {
    const h = read().find((x) => x.id === id && x.status === "waiting");
    if (h) write(read().map((x) => (x.id === id ? { ...x, status: "rejected" as const } : x)));
    return !!h;
  },
};
