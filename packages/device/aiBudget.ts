import { utcDay } from "@utopia/util/date";
import { ls } from "@utopia/util/store";
import { tryParse } from "@utopia/util/json";
// The opt-in AI cap of a widget (WidgetDef.ai.perDay): a per-widget, per-day counter kept on this device. Widgets never call a model unless the person turned it on;
// `take` is the only gate an AI refresh may pass, so the cap is enforced in code, and `left` is what the widget's edit screen and the widget show.
const KEY = "utopia:widget-ai-use";
const day = (now: number) => utcDay(now);
const read = (): Record<string, { d: string; n: number }> => { return tryParse(ls().getItem(KEY), {}); };
export const aiUse = {
  left(widget: string, perDay: number, now = Date.now()): number { const u = read()[widget]; return Math.max(0, perDay - (u?.d === day(now) ? u.n : 0)); },
  /** One call: true and counted, or false when today's cap is used up. */
  take(widget: string, perDay: number, now = Date.now()): boolean {
    if (!aiUse.left(widget, perDay, now)) return false;
    const all = read(), u = all[widget];
    all[widget] = { d: day(now), n: (u?.d === day(now) ? u.n : 0) + 1 };
    ls().setItem(KEY, JSON.stringify(all));
    return true;
  },
};
