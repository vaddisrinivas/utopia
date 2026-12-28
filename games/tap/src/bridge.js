// Thin adapter over Utopia's game bridge (ADR 0026): window.utopia.save / load / score / scores / link. Wire any change HERE, nowhere else.
// Outside Utopia (a browser tab, the checks) bests live in localStorage, and "scores" is just this device's.
const host = () => (typeof window !== "undefined" ? window.utopia : undefined);
const LS = "tap.bests";
let bests = {}, read = false, unsaved = false;

const readLocal = () => {
  try {
    return JSON.parse(localStorage.getItem(LS) || "{}");
  } catch {
    return {};
  }
};
/** Every game's best score: { [gameId]: number }, the higher of what is known here and what is stored. Asked each time: a load may have failed before, or a sync may have come. */
export async function loadBests() {
  let got = null;
  try {
    got = (await host()?.load?.())?.bests ?? null;
    read = true;
  } catch {
    read = false; // not in Utopia, or refused
  }
  for (const [id, v] of [...Object.entries(readLocal()), ...Object.entries(got ?? {})]) if (!(bests[id] >= v)) bests[id] = v;
  return bests;
}
/** Record a finished game's score. Returns true when it is a new best. The bridge keeps the shared top scores; this keeps the personal best. */
export async function finish(id, value) {
  const all = await loadBests(), isBest = value > (all[id] ?? 0);
  if (isBest) {
    all[id] = value;
    unsaved = true;
    try {
      localStorage.setItem(LS, JSON.stringify(all));
    } catch {
      /* sealed frame: no storage */
    }
  }
  // over a slot that couldn't be read nothing is written: the best waits for the next game that ends
  if (unsaved && read) host()?.save?.({ bests: all }).then(() => (unsaved = false), () => {});
  host()?.score?.(value)?.catch(() => {});
  return isBest;
}
/** The top scores among the people this game's scores are shared with: [{ name, value, me }]. */
export async function topScores() {
  try {
    return (await host()?.scores?.()) ?? [];
  } catch {
    return [];
  }
}
/** An invite for friends to share scores with (empty outside Utopia). */
export async function invite() {
  try {
    return (await host()?.link?.()) ?? "";
  } catch {
    return "";
  }
}
export const inUtopia = () => !!host();
