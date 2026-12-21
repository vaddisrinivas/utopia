// The game engine (game.ts) reads the app functions through this port, so blocks does not import runtime (ADR 0097): runtime/functions.ts registers them as it loads.
// `F` is the a2ui function type; it comes from the caller, so this file imports nothing.
type Fns<F> = { utopiaFunctions: Record<string, F>; appFunctions: (defs: unknown, base: Readonly<Record<string, F>>) => Record<string, F> };
let fns: Fns<never> | null = null;
export const setGameFns = <F>(f: Fns<F>): void => { fns = f as unknown as Fns<never>; };
export const gameFns = <F>(): Fns<F> => { if (!fns) throw new Error("a game was built before packages/runtime/functions.ts loaded: import it first"); return fns as unknown as Fns<F>; };
