// What a watch sends the phone, and what the phone tells the watch (docs/decisions/0033-watch-companions.md). The wire format is
// ADR 0032's: one JSON object under 4 KB with `v: 1` and a type `t`. A watch's input is an `in` message with `src: "watch"`. The
// watch apps (targets/watch, plugins/wear) and the native module (modules/utopia-watch) only carry this text; it is read here.
const WATCH_BUTTONS = ["a", "b", "x", "y"] as const;
type WatchInput =
  | { k: "btn"; id: (typeof WATCH_BUTTONS)[number]; down: boolean }
  | { k: "axis"; id: "crown"; x: number } // the Digital Crown or rotary bezel: a turn since the last message, -1 to 1
  | { k: "tap"; x: number; y: number }
  | { k: "tilt"; x: number; y: number }
  | { k: "hr"; bpm: number };
export type WatchMessage = WatchInput & { v: 1; t: "in"; ms: number; src: "watch" };
/** The parts a watch can show; the game's layout decides which. `hr` also tells the watch it may measure. */
const WATCH_PARTS = ["buttons", "tap", "crown", "tilt", "hr"] as const;

const MAX = 4096, num = (n: unknown, lo: number, hi: number) => (typeof n === "number" && Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : null);

/** A watch message as live input, or null: not JSON, too big, the wrong version or type, or a field outside its range. Numbers are clamped. */
export function decodeWatch(raw: string): WatchMessage | null {
  if (typeof raw !== "string" || raw.length > MAX) return null;
  let m: Record<string, unknown>;
  try { m = JSON.parse(raw); } catch { return null; }
  if (!m || typeof m !== "object" || m.v !== 1 || m.t !== "in" || typeof m.ms !== "number" || !Number.isFinite(m.ms)) return null;
  const head = { v: 1 as const, t: "in" as const, ms: m.ms, src: "watch" as const }, x = num(m.x, -1, 1), y = num(m.y, -1, 1);
  switch (m.k) {
    case "btn": return (WATCH_BUTTONS as readonly unknown[]).includes(m.id) && typeof m.down === "boolean" ? { ...head, k: "btn", id: m.id as "a", down: m.down } : null;
    case "axis": return m.id === "crown" && x !== null ? { ...head, k: "axis", id: "crown", x } : null;
    case "tap": case "tilt": return x !== null && y !== null ? { ...head, k: m.k, x, y } : null;
    case "hr": { const bpm = num(m.bpm, 0, 255); return bpm !== null && bpm >= 20 ? { ...head, k: "hr", bpm: Math.round(bpm) } : null; }
    default: return null;
  }
}

/** Phone to watch: which parts to show. Anything not in WATCH_PARTS is dropped. */
export const watchLayout = (parts: readonly string[]) => JSON.stringify({ v: 1, t: "layout", parts: WATCH_PARTS.filter((p) => parts.includes(p)) });
/** Phone to watch: a live session began or ended. The watch measures heart rate only while `hr` is true. */
export const watchSession = (on: boolean, hr: boolean) => JSON.stringify({ v: 1, t: "session", on, hr: on && hr });
