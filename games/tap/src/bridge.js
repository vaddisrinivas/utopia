// Thin adapter over Utopia's game bridge (ADR 0026): window.utopia.save / load / score / scores / link. Wire any change HERE, nowhere else.
// Outside Utopia (a browser tab, the checks) bests live in localStorage, and "scores" is just this device's.
const host = () => (typeof window !== "undefined" ? window.utopia : undefined);
const LS = "tap.bests";
let bests = null;

const readLocal = () => {
  try {
    return JSON.parse(localStorage.getItem(LS) || "{}");
  } catch {
    return {};
  }
};
/** Every game's best score: { [gameId]: number }. Asked once; the bridge may refuse, so it falls back to this device's. */
export async function loadBests() {
  if (bests) return bests;
  let got = null;
  try {
    got = (await host()?.load?.())?.bests ?? null;
  } catch {
    /* not in Utopia, or refused */
  }
  bests = { ...readLocal(), ...got };
  return bests;
}
/** Record a finished game's score. Returns true when it is a new best. The bridge keeps the shared top scores; this keeps the personal best. */
export async function finish(id, value) {
  const all = await loadBests(), isBest = value > (all[id] ?? 0);
  if (isBest) {
    all[id] = value;
    try {
      localStorage.setItem(LS, JSON.stringify(all));
    } catch {
      /* sealed frame: no storage */
    }
    host()?.save?.({ bests: all }).catch(() => {});
  }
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
