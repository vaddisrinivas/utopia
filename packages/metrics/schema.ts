import { z } from "zod";

/** Opt-in aggregate metrics (ADR 0003: no account, no server). Counts per event name per day; never ids, text or payloads. */
export const EVENT = /^[a-z][a-z0-9.-]{0,39}$/;
export const DAY = /^\d{4}-\d{2}-\d{2}$/;

export const MetricsStore = z.object({
  v: z.literal(1),
  on: z.boolean(),
  /** day -> event name -> count */
  days: z.record(z.string().regex(DAY), z.record(z.string().regex(EVENT), z.number().int().positive())),
});
export type MetricsStore = z.infer<typeof MetricsStore>;

/** The file the person saves by hand and sends, if they choose to. */
export const MetricsExport = z.object({
  format: z.literal("utopia-metrics"),
  v: z.literal(1),
  from: z.string().regex(DAY),
  to: z.string().regex(DAY),
  counts: z.record(z.string().regex(EVENT), z.number().int().positive()),
  days: z.record(z.string().regex(DAY), z.record(z.string().regex(EVENT), z.number().int().positive())),
});
export type MetricsExport = z.infer<typeof MetricsExport>;
