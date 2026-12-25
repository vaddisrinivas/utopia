// Erased means erased (ADR 0172): a web erase marks the store. A tab of the site opened before the mark still holds everything in memory: it writes nothing back, and starts again.
export const WIPED = "utopia:wiped";
let born: string | null = null;
/** The mark this tab saw when it opened its store, or the one it has just set itself. */
export const bornWith = (mark: string | null) => void (born = mark);
// No mark says nothing: only an erase writes one. Site data cleared under an open tab must not stop its saving.
export const outlived = (mark: string | null) => mark !== null && mark !== born && (globalThis.location?.reload?.(), true);
