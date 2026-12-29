import type { UtopiaPackage } from "@utopia/runtime/package";

type J = Record<string, any>;
const strings = (x: unknown): string => (typeof x === "string" ? x : x && typeof x === "object" ? Object.values(x).map(strings).join(" ") : "");
const PLAIN = new Set(["Column", "Row", "Text", "Button", "Icon", "Tabs", "Divider", "Card", "TextField", "CheckBox", "DateTimeInput", "ChoicePicker", "Slider", "Modal", "Grid", "Box", "Spacer", "Collapsible", "Section", "Stat", "Badge"]);
const objects = (x: unknown, seen: (o: J) => void): void => { if (!x || typeof x !== "object") return; if (!Array.isArray(x)) seen(x as J); Object.values(x).forEach((v) => objects(v, seen)); };

/** What a person can reach in an app by tapping: the device features (and the site each one opens), and the views they see. Not the labels: those may change. */
export function reach(pkg: UtopiaPackage): string[] {
  const out = new Set<string>(), actions = (pkg.utopia.actions ?? {}) as J, called = new Set<string>();
  const run = (name: unknown): void => {
    if (typeof name !== "string" || called.has(name) || !actions[name]) return; called.add(name);
    objects(actions[name], (o) => {
      if (typeof o.call === "string") run(o.call);
      if (typeof o.native !== "string" || o.native === "haptic") return;
      const site = /https?:\/\/([a-z0-9.-]+)/.exec(strings(o.args))?.[1]; out.add([o.native, site].filter(Boolean).join(" "));
    });
  };
  for (const m of pkg.messages as J[]) {
    const by = new Map<string, J>((m.createSurface?.components ?? []).map((c: J) => [c.id, c])), done = new Set<string>();
    const visit = (id: unknown): void => {
      const c = typeof id === "string" && !done.has(id) ? by.get(id) : undefined; if (!c || c.visible === false) return; done.add(c.id);
      if (!PLAIN.has(c.component)) out.add(c.component);
      objects(c, (o) => { if (o.event) objects([o.event], (e) => run(e.name)); if (o.componentId) visit(o.componentId); });
      [c.children, c.child, c.item?.view, c.trigger, c.content, (c.tabs ?? []).map((t: J) => t.child)].flat().forEach(visit);
    };
    visit("root");
  }
  return [...out].sort();
}
