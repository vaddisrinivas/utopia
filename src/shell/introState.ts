import { soloApp } from "../../packages/device/solo";

const KEY = "utopia:intro"; // this device has seen it

/** More ways in, each a button under the two choices (Sign in with Google adds itself here). `close` ends the welcome. */
export const introWays: { label: string; icon?: string; onPress: (close: () => void) => void }[] = [];

export const opened = new Set<() => void>(), closed = new Set<() => void>();
/** Settings: show the intro again. */
export const showIntro = () => opened.forEach((f) => f());
/** End the welcome (the sheet that holds it listens). */
export const closeIntro = () => closed.forEach((f) => f());
/** The intro has been seen on this device (so other first-visit notes can wait for it). */
export const introSeen = () => !!globalThis.localStorage.getItem(KEY);
export const markIntro = () => globalThis.localStorage.setItem(KEY, "1");
/** Whether the first launch should show it: nothing seen yet, landing on home (not a link into an app or a page), not one-app mode, and not shown as one app. */
export const introDue = (path: string, locked: boolean) => path === "/" && !locked && !soloApp() && !globalThis.localStorage.getItem(KEY);
