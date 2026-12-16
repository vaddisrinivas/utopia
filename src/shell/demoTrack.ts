// ADR 0070 (R2): a demo track (spec/v3/demo.schema.json) turned into frames the player shows. Pure: no timers, no drawing.
type DemoTarget = { id?: string; label?: string; selector?: string };
export type DemoStep = { do: "open" | "tap" | "type" | "scroll" | "wait" | "caption" | "highlight" | "set"; target?: DemoTarget; screen?: string; text?: string; key?: string; path?: string; value?: unknown; ms?: number; direction?: "up" | "down" | "left" | "right" };
export type DemoTrack = { version: 1; title?: string; seed?: Record<string, unknown>; loop?: boolean; steps: DemoStep[] };
/** One thing to show: apply the step, move the pointer to its target (never with reduced motion), show its caption for `ms`. */
export type Frame = { step: DemoStep; caption?: string; point: boolean; ms: number };
const MOVES = new Set(["tap", "type", "scroll", "highlight"]);

/** Frames for a track. With reduced motion nothing moves and nothing is timed: a step with no words of its own and no data effect (wait, a bare pointer move) is dropped, so the person reads captions at their own pace. */
export function frames(track: DemoTrack, reduced: boolean): Frame[] {
  const out: Frame[] = [];
  for (const step of track.steps) {
    const caption = step.do === "caption" ? step.text ?? step.key : undefined;
    const ms = step.ms ?? (step.do === "caption" ? 2500 : step.do === "type" ? 200 + 60 * (step.text?.length ?? 0) : 700);
    if (reduced && !caption && (step.do === "wait" || step.do === "highlight" || step.do === "scroll")) continue;
    out.push({ step, caption, point: !reduced && MOVES.has(step.do), ms: reduced ? 0 : ms });
  }
  return out;
}
