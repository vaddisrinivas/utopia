// Things a person said no to or has learned (T019, T050): declined suggestions and tips already used stay away for good, on this device.
import { tryParse } from "@utopia/util/json";
const KEY = "utopia:dismissed";
type Kind = "suggestion" | "tip";
const all = (): Record<Kind, string[]> => { const v = tryParse<Partial<Record<Kind, string[]>> | null>(globalThis.localStorage?.getItem(KEY), null); return { suggestion: v?.suggestion ?? [], tip: v?.tip ?? [] }; };
/** Mark `id` as declined (a suggestion) or used (a tip). */
export const dismiss = (kind: Kind, id: string): void => { const d = all(); if (!d[kind].includes(id)) d[kind] = [...d[kind], id].slice(-500); globalThis.localStorage?.setItem(KEY, JSON.stringify(d)); };
export const isDismissed = (kind: Kind, id: string): boolean => all()[kind].includes(id);
/** `items` without the dismissed ones. */
export const undismissed = <T extends { id: string }>(kind: Kind, items: T[]): T[] => { const gone = new Set(all()[kind]); return items.filter((i) => !gone.has(i.id)); };
/** Offer suggestions again: forget one kind. */
export const forgetDismissed = (kind: Kind): void => { const d = all(); d[kind] = []; globalThis.localStorage?.setItem(KEY, JSON.stringify(d)); };
