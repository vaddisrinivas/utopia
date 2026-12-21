// The one port through which the renderer reaches the shell (ADR 0096). The composition root (src/app/_layout.tsx, test/setup/app.ts) installs the real host.
export type Host = typeof import("../../src/shell/host").services;
// on globalThis so a test that resets modules keeps the installed host
const G = globalThis as { __utopiaHost?: Host };
export const setHost = (x: Host) => void (G.__utopiaHost = x);
export const host = (): Host => G.__utopiaHost ?? (() => { throw new Error("renderer host not installed: call setHost in the composition root"); })();
const f = <K extends keyof Host>(k: K): Host[K] => ((...a: unknown[]) => (host()[k] as (...x: unknown[]) => unknown)(...a)) as Host[K]; // calls resolve at use, so catalogs built at import time still work once installed
export const w = f("w"), nm = f("nm"), localize = f("localize"), lh = f("lh"), locale = f("locale"), track = f("track"), lang = f("lang");
