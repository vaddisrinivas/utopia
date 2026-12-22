// Who wants to hear that data changed outside the running app (undo, restore, import and sync tell; screens listen).
const changes = new Set<() => void>();
/** Screens that list apps redraw after a remove, a reset or an undo. */
export const listen = (f: () => void) => (changes.add(f), () => void changes.delete(f));
/** Tell every screen that lists apps that Utopia changed under it (a restore, an import, a sync), so it reads again. */
export const tell = () => changes.forEach((f) => f());
