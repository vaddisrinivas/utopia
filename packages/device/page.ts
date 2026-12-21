// Home's page (ADR 0060): stored as a user document (this device, `utopia:page`; each replaced copy kept in `utopia:page:history`), the default page made from the
// installed apps, the templates, and the catalog's widgets (published like apps, checked by the same gate before they are installed).
import { apply, clean, did, fresh, merge, SIZES, type Block, type Hist, type Page, type Template } from "@utopia/blocks/page";
import { newId } from "@utopia/util/id";
import { library } from "./device";
import { onHome } from "./home";
import { checkWidget, custom, grants, widgetsOf, type WidgetDef } from "./widgets";
import classic from "../../catalog/home-templates/classic.json";
import family from "../../catalog/home-templates/family.json";
import fitness from "../../catalog/home-templates/fitness.json";
import focus from "../../catalog/home-templates/focus.json";
import minimal from "../../catalog/home-templates/minimal.json";
import bikeWeek from "../../catalog/widgets/bike-week.widget.json";
import caffeine from "../../catalog/widgets/caffeine.widget.json";
import cashFlow from "../../catalog/widgets/cash-flow-chart.widget.json";
import coldPlunge from "../../catalog/widgets/cold-plunge.widget.json";
import courses from "../../catalog/widgets/course-progress.widget.json";
import focusSessions from "../../catalog/widgets/focus-sessions.widget.json";
import nextBills from "../../catalog/widgets/next-bills.widget.json";
import quotes from "../../catalog/widgets/quote-of-the-day.widget.json";
import spending from "../../catalog/widgets/spending-buckets.widget.json";
import actions from "../../catalog/widgets/todays-actions.widget.json";

const KEY = "utopia:page", HIST = "utopia:page:history", SEEN = new Set<() => void>();
const ls = () => globalThis.localStorage;
const read = <T,>(k: string, d: T): T => { try { return (JSON.parse(ls().getItem(k) ?? "null") as T) ?? d; } catch { return d; } };

export const templates = [focus, family, fitness, minimal, classic] as unknown as Template[];
/** Widgets the catalog offers: a widget and the plain words for what it needs. `needs` are the apps it reads. */
export type CatalogWidget = { widget: WidgetDef; about: string; needs: string[] };
export const widgetCatalog: CatalogWidget[] = ([bikeWeek, caffeine, cashFlow, coldPlunge, courses, focusSessions, nextBills, quotes, spending, actions] as unknown as { widget: WidgetDef; about: string }[])
  .map((c) => ({ ...c, needs: (c.widget.sources ?? []).map((s) => s.app) }));
/** Installs a catalog widget as a custom one, once the person has allowed each app it reads (`allow`: the apps they said yes to). Same checker as everything else. */
export function installCatalog(c: CatalogWidget, allow: string[]): WidgetDef {
  for (const a of c.needs) if (allow.includes(a)) grants.set(c.widget.id, a, true);
  return custom.save(c.widget, (a) => grants.has(c.widget.id, a));
}
/** Every catalog widget passes the gate once its apps are allowed: what publishing checks. */
export const verifyCatalog = (c: CatalogWidget) => checkWidget(c.widget, { granted: () => true });

/** The page made from what is installed (ids are fixed, so the same apps give the same page and a screen can read it again and again): a heading, then each app that has numbers, the first two wider. */
export function defaultPage(): Page {
  const apps = library.all(), pins = library.pinned(), order = [...pins.flatMap((id) => apps.filter((a) => a.utopia.id === id)), ...apps.filter((a) => !pins.includes(a.utopia.id))];
  const withStats = order.filter((a) => (a.utopia.widgets?.length ?? 0) > 0 || (a.utopia.widget?.length ?? 0) > 0 || a.messages.some((m) => "createSurface" in m && JSON.stringify(m).includes('"Stat"'))).slice(0, 8);
  return [{ id: "d-today", type: "heading", text: "Today" }, ...withStats.map((a): Block => ({ id: `d-${a.utopia.id}`, type: "widget", app: a.utopia.id, widget: widgetsOf(a)[0].id, size: "m" }))];
}
/** The page now: the stored one, else the default (not stored until the person changes something). */
export const page = {
  get: (): Page => { const s = ls().getItem(KEY); return s === null ? defaultPage() : clean(read<unknown>(KEY, [])); },
  stored: () => ls().getItem(KEY) !== null,
  /** Saves the page; the one it replaces goes to history (the last 20), so nothing is lost. */
  set(next: Page) {
    const before = page.get();
    if (page.stored()) ls().setItem(HIST, JSON.stringify([{ at: Date.now(), page: before }, ...read<{ at: number; page: Page }[]>(HIST, [])].slice(0, 20)));
    ls().setItem(KEY, JSON.stringify(clean(next)));
    library.syncSoon();
    SEEN.forEach((f) => f());
  },
  history: () => read<{ at: number; page: Page }[]>(HIST, []),
  /** Another device's copy arrives: merged in, never replacing a block. */
  take: (theirs: unknown) => page.set(merge(page.get(), clean(theirs))),
  /** Applies a template; `replace` keeps the replaced page in history. */
  template(id: string, replace = false) {
    const t = templates.find((x) => x.id === id);
    if (!t) return;
    const apps = library.all(), fill = apps.slice(0, t.fill ?? 0).map((a) => ({ app: a.utopia.id, widget: widgetsOf(a)[0].id }));
    page.set(apply(page.get(), t, { replace, installed: (a) => !!library.get(a), newId, fill }).page);
  },
  on: (f: () => void) => { SEEN.add(f); const off = onHome(f); return () => { SEEN.delete(f); off(); }; },
};
export const initial = (): { page: Page; hist: Hist } => ({ page: page.get(), hist: fresh() });
export { did, SIZES };
