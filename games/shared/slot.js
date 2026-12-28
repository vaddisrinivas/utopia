// A game's one save slot, kept safe from the two ways an older save can wipe it: a load that failed, and a sync that arrived while the game was open.
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const copy = (v) => JSON.parse(JSON.stringify(v ?? null)); // the game goes on changing what it loaded and what it saves
const plain = (v) => !!v && typeof v === "object" && !Array.isArray(v);
/** `mine` over `now`, where only what this game changed since `was` counts. Both changed a number (a best, a count): the higher. Anything else both changed: mine, the last writer. A key in `whole` is one thing (an unfinished game): never half of each. */
function merge(was, mine, now, whole = []) {
  if (same(mine, was)) return now;
  if (same(now, was)) return mine;
  if (typeof mine === "number" && typeof now === "number") return Math.max(mine, now);
  if (!plain(mine) || !plain(now)) return mine;
  const w = plain(was) ? was : {};
  return Object.fromEntries([...new Set([...Object.keys(now), ...Object.keys(mine)])].map((k) => [k, whole.includes(k) && !same(mine[k], w[k]) ? mine[k] : merge(w[k], mine[k], now[k])]).filter(([, v]) => v !== undefined));
}

/** `load` tries three times. If all fail, `save` writes nothing: the game started empty, and that must not replace what is stored. Saves run one after another. */
export function slot(b, whole) {
  let seen = null, read = false, tail = Promise.resolve();
  return {
    async load() {
      for (let i = 0; i < 3 && !read; i++) {
        if (i) await new Promise((r) => setTimeout(r, 300));
        await b.load().then((d) => ((seen = copy(d)), (read = true)), () => {});
      }
      return copy(seen);
    },
    save(data) {
      const mine = copy(data);
      return (tail = tail.then(async () => {
        if (!read) return;
        await b.save(merge(seen, mine, await b.load(), whole) ?? mine);
        seen = mine;
      }).catch(() => null));
    },
  };
}
