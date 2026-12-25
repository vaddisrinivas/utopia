import { readJson } from "./store";
// Where each app was left (packages/device/resume.ts keeps it), for code that may not import the device package.
export const RESUME = (id: string) => `utopia:resume:${id}`;
/** Apps with a screen open now: their stack is newer than the kept one. */
export const openNow = new Map<string, { stack: string[] }>();
/** The screens `id` is on, or was left on, innermost last; [] when it was left on its first screen. */
export const leftOn = (id: string): string[] => openNow.get(id)?.stack ?? readJson<{ stack?: string[] } | null>(RESUME(id), null)?.stack ?? [];
