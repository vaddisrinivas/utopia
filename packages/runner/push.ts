// Push, the seam for N7 (device push via Expo push tokens). The device's flows call native("notify" | "speak", …) when a rule
// fires; headless there is no screen, so the runner turns those into a push instead. `expoPush` POSTs to Expo's push service for
// every device token the synced store holds; until a token exists it only logs, so a runner with no phone paired
// yet loses nothing. Phones only: Expo push reaches iOS/Android. The web uses its own in-app/local notifications (reminders.ts);
// a Mac/Windows runner can send push to the owner's phones but cannot be pushed to itself.
import { netFetch } from "@utopia/net/fetch";
const fetch = netFetch("push");

/** One thing to push to the owner's device(s). `data` rides along for the app to open to the right place (N7's job). */
export type PushMessage = { title: string; body: string; data?: Record<string, unknown> };

/** What N7 implements. The runner only ever calls send(); it never holds tokens or talks to a push service itself. */
export type PushSender = { send: (msg: PushMessage) => Promise<void> };

/**
 * Turns a device native() call into a push, for use as the headless env's `native`. notify/speak become a push; anything else
 * a headless host can't do (vibrate, open a URL, pick a file…) is dropped, the same no-op it is during a phone's background run.
 */
export const pushNative = (push: PushSender) => async (kind: string, args: unknown, _app?: string): Promise<unknown> => {
  if (kind === "notify") {
    const a = (args ?? {}) as { title?: unknown; body?: unknown; data?: unknown };
    await push.send({ title: String(a.title ?? ""), body: String(a.body ?? ""), data: a.data && typeof a.data === "object" ? (a.data as Record<string, unknown>) : undefined });
    return new Date().toISOString(); // device.notify returns when it will show; immediate here
  }
  if (kind === "speak") {
    await push.send({ title: "Utopia", body: String(args ?? "") });
    return undefined;
  }
  return undefined; // not available off-device
};

type Op = { run?: (c: { kind: string; args: unknown; a: Record<string, unknown>; app: string }) => unknown };
/** Sends the notify and speak ops of a process with no screen to the phone, beside what each already does (its inbox line). A reminder for later, repeated, tied to a row or cancelled is no push now. `hide`: a locked app's name, said in place of its text. */
export function pushOps(ops: Map<string, Op>, push: PushSender, hide: (app: string) => string | undefined) {
  const send = pushNative(push);
  for (const kind of ["notify", "speak"]) {
    const own = ops.get(kind)?.run;
    ops.set(kind, { ...ops.get(kind), run: async (c) => {
      const later = kind === "notify" && (["at", "repeat", "cancel", "follows"].some((k) => c.a[k] != null) || Number(c.a.inSeconds) > 60), name = hide(c.app);
      if (!later) await (name ? send("notify", { title: name, body: "Locked: open the app to see it" }) : send(kind, c.args));
      return own?.(c);
    } });
  }
}

/** Expo's push service. One request carries up to 100 messages (https://docs.expo.dev/push-notifications/sending-notifications/). */
export const EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send";

export type ExpoPushOpts = {
  /** The owner's device Expo push tokens, read fresh each send (the synced snapshot's `push`). [] → nothing paired yet, so it logs. */
  tokens: () => string[];
  fetch?: typeof fetch;
  log?: (line: string) => void;
  /** A token Expo reports gone (DeviceNotRegistered): dropped from the registry so the next sync forgets it. */
  forget?: (token: string) => void;
};

/**
 * The real N7 sender: POSTs each push to Expo's push service for every registered device token (iOS/Android). While no token
 * exists it only logs each push. One bad
 * token never fails the rest: a network/HTTP failure is logged and the batch skipped; Expo's per-message errors are logged, and
 * a DeviceNotRegistered token is handed to `forget`. The runner holds only these tokens, never any app data or key.
 */
export function expoPush(opts: ExpoPushOpts): PushSender & { sent: PushMessage[] } {
  const f = opts.fetch ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
  const log = opts.log ?? ((l: string) => console.log(l));
  const sent: PushMessage[] = [];
  return {
    sent,
    send: async (msg) => {
      sent.push(msg);
      const to = [...new Set(opts.tokens().filter(Boolean))];
      if (!to.length) return void log(`[push] no device registered — ${msg.title}${msg.body ? ` — ${msg.body}` : ""}`);
      for (let i = 0; i < to.length; i += 100) {
        const batch = to.slice(i, i + 100);
        const body = batch.map((t) => ({ to: t, title: msg.title, body: msg.body, ...(msg.data ? { data: msg.data } : {}) }));
        let res: Awaited<ReturnType<typeof f>>;
        try {
          res = await f(EXPO_PUSH_URL, { method: "POST", headers: { "content-type": "application/json", accept: "application/json" }, body: JSON.stringify(body) });
        } catch (e) {
          log(`[push] send failed: ${e instanceof Error ? e.message : String(e)}`);
          continue;
        }
        if (!res.ok) {
          log(`[push] Expo said ${res.status}`);
          continue;
        }
        const out = (await res.json().catch(() => ({}))) as { data?: { status?: string; message?: string; details?: { error?: string } }[] };
        (out.data ?? []).forEach((r, j) => {
          if (r?.status !== "error") return;
          log(`[push] Expo rejected ${batch[j].slice(0, 14)}…: ${r.details?.error ?? r.message ?? "unknown"}`);
          if (r.details?.error === "DeviceNotRegistered") opts.forget?.(batch[j]);
        });
      }
    },
  };
}
