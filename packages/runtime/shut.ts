/** Whether an app is locked and shut right now (sync/applock.ts sets the real checks). Here so home.ts, search and the AI can ask without loading device auth. */
let check: (id: string) => boolean = () => false, lockedCheck: (id: string) => boolean = () => false;
export const isShut = (id: string) => check(id);
/** Locked at all, open or not. */
export const isLocked = (id: string) => lockedCheck(id);
export const setShutCheck = (f: (id: string) => boolean, locked: (id: string) => boolean) => void ((check = f), (lockedCheck = locked));
