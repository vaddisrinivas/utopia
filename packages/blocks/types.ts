// Shared data types (Task, Event, Contact, Note, Place): a registry of common shapes, as DATA (packages/types/*.json), not code.
// A list declares one with utopia.types ("items": "task"); shapeOf and acceptsOf then read the common fields and share-sheet roles
// from here, so any Task-producing app interoperates with any Task-consuming app without a private agreement. Add one: a JSON file
// in packages/types/ (id, label, fields, optional accepts), then list it below.
import type { Accepts, Shape, UtopiaPackage } from "../runtime/package";
import contact from "../../packages/types/contact.json";
import event from "../../packages/types/event.json";
import note from "../../packages/types/note.json";
import place from "../../packages/types/place.json";
import task from "../../packages/types/task.json";

/** One shared type: its fields (a Shape) and, optionally, the share-sheet/workflow roles a consumer's list inherits. */
export type TypeDef = { id: string; label: string; fields: Shape; accepts?: Accepts };
export const TYPES: Record<string, TypeDef> = Object.fromEntries(([task, event, contact, note, place] as unknown as TypeDef[]).map((t) => [t.id, t]));
/** The built-in type names; installed apps may add more (`utopia.contributes.types`, adopted below). A list may name one this build doesn't know (lint warns, it still installs). */
export const TYPE_IDS = Object.keys(TYPES);
/** Whether a type is known here: built in, or added by an installed app. */
export const knownType = (name: string) => Object.hasOwn(TYPES, name);
/** Makes `extra` (types contributed by installed, allowed apps) the added types; a built-in one is never replaced. */
export function adoptTypes(extra: Record<string, TypeDef>) {
  for (const id of Object.keys(TYPES)) TYPE_IDS.includes(id) || delete TYPES[id];
  for (const [id, d] of Object.entries(extra)) TYPE_IDS.includes(id) || (TYPES[id] = d);
}

/** The common fields of a shared type, or undefined for none/an unknown name. */
export const typeShape = (name: unknown): Shape | undefined => (typeof name === "string" ? TYPES[name]?.fields : undefined);
/** The share-sheet roles a shared type carries, or undefined for none/an unknown name. */
export const typeAccepts = (name: unknown): Accepts | undefined => (typeof name === "string" ? TYPES[name]?.accepts : undefined);

/** The shared type a list declares in `utopia.types`, if it's one this Utopia knows. */
export const typeOfList = (p: Pick<UtopiaPackage, "utopia"> | null | undefined, key: string): string | undefined => {
  const t = p?.utopia.types?.[key];
  return typeof t === "string" && TYPES[t] ? t : undefined;
};

/** Across installed apps, every shared list of a type: its app id and list key, so a consumer reads any producer without naming it. */
export const sharedOfType = (apps: UtopiaPackage[], type: string): { app: string; key: string }[] =>
  apps.flatMap((p) => (p.utopia.shares ?? []).flatMap((k) => (typeOfList(p, k) === type ? [{ app: p.utopia.id, key: k }] : [])));
