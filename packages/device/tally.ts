import { createMetrics } from "@utopia/device/metrics";
/** Emits one aggregate counter (ADR 0003): a no-op unless the person opted in; fixed words only, never ids or text. */
export const tally = (name: "app.open" | "record.save" | "create.done") => {
  try { createMetrics({ get: (k) => globalThis.localStorage?.getItem(k) ?? null, set: (k, v) => globalThis.localStorage?.setItem(k, v) }).count(name); } catch { /* storage unavailable: counting is optional */ }
};
