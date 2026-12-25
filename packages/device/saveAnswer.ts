import { library } from "./device";
import { UserError } from "@utopia/util/say";
import { drop, dropTargets } from "./home";
import { acceptsOf, initialData, type UtopiaPackage } from "@utopia/runtime/package";
import { usable } from "@utopia/runtime/ran";

/** The idea Create starts from: what was asked and what came back. Kept short enough for a route param. */
export const ideaOf = (q: string, a: string) => `Make an app for this.\n\nI asked: ${q.trim()}\n\nThe answer: ${a.trim()}`.slice(0, 1500);
export const createRoute = (q: string, a: string) => ({ pathname: "/create" as const, params: { d: ideaOf(q, a) } });

/** Lists of apps you've allowed that can take text: ones that declare a text field first, then ones whose items have a text-like field (or none yet). */
export function noteTargets(text: string) {
  const apps = library.all().filter((a) => usable(a.utopia.id));
  return dropTargets(apps, { text }, (id) => library.usage()[id]?.at ?? 0).filter((t) => {
    const a = acceptsOf(t.app, t.key);
    if (a) return !!a.text;
    const d = ((library.data(t.app.utopia.id) ?? initialData(t.app))[t.key] ?? []) as Record<string, unknown>[], like = d.find((i) => i && typeof i === "object");
    return !like || Object.entries(like).some(([k, v]) => k !== "id" && typeof v === "string" && !/^\d{4}-\d{2}-\d{2}/.test(v));
  });
}

/** Keeps the answer in a list; returns the app's name for the toast (a throw, toasted, when it could not be stored). */
export const saveNote = (app: UtopiaPackage, key: string, text: string) => {
  if (!drop(app, key, { text })) throw new UserError("It wasn't saved in {name}: this device couldn't store it", { name: app.name });
  return app.name;
};

