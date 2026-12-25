// ical.js (~60 KB) is not in the start-up bundle (ADR 0063): it loads after Home or at first use. `ICAL` is the library; a call before it has loaded
// starts the load and throws `Loading` (a sync .ics function fails once, then works), like the other lazy libraries.
import type Real from "ical.js";
import { lazyLib } from "@utopia/util/lazyLib";
const lib = lazyLib(() => import("ical.js").then((m) => m.default));
/** For an async caller that must not meet `Loading`. */
export const loadIcal = () => lib.start();
export const ICAL = new Proxy({} as typeof Real, { get: (_, k) => lib.use()[k as keyof typeof Real] });
