// Keyboard shortcuts are for the web and the Mac app (keys.web.ts); phones have none.
/** Starts listening; returns a stop function. */
export const installKeys = (): (() => void) => () => undefined;
/** The shortcuts, for Settings; none here. */
export const shortcuts = (): [string, string][] => [];
