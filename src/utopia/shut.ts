/** Whether an app is locked and shut right now (applock.ts sets the real check). Here so home.ts can ask without loading device auth. */
let check: (id: string) => boolean = () => false;
export const isShut = (id: string) => check(id);
export const setShutCheck = (f: (id: string) => boolean) => void (check = f);
