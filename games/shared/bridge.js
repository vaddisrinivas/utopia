// The only way out of the sealed frame (ADR 0026): window.utopia, from src/games/utopia-game.js (the build inlines it). Saves, scores and rooms are the game's own.
// Outside Utopia (a browser tab, the checks) the same calls run on a local stand-in: localStorage, and rooms shared between tabs of one browser through BroadcastChannel.
import { slot } from "./slot.js";

const sealed = window.parent !== window;
const rid = () => Math.random().toString(36).slice(2, 8);
const ls = (k, v) => {
  try {
    return v === undefined ? JSON.parse(localStorage.getItem(k) || "null") : localStorage.setItem(k, JSON.stringify(v));
  } catch {
    return null; // private mode
  }
};

function standalone(name) {
  let code, state = null, bc;
  const open = () => {
    bc = new BroadcastChannel(`utopia-room:${name}:${code}`);
    bc.onmessage = (e) => (e.data === "hello" ? bc.postMessage({ d: state }) : e.data?.d && (state = { ...state, ...e.data.d }));
    bc.postMessage("hello");
  };
  return {
    save: async (data) => ls(`${name}.save`, data),
    load: async () => ls(`${name}.save`),
    score: async (value) => ls(`${name}.scores`, [...(ls(`${name}.scores`) || []), { name: "You", value, at: Date.now(), me: true }].sort((a, b) => b.value - a.value).slice(0, 20)),
    scores: async () => ls(`${name}.scores`) || [],
    room: {
      create: async () => ((code = rid()), open(), `local:${code}`),
      join: async (invite) => ((code = String(invite).replace(/^local:/, "")), open()),
      get: async () => (code ? { state, people: [], host: true, waiting: false } : null),
      set: async (next) => {
        const d = Object.fromEntries(Object.entries(next).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(state?.[k])));
        state = next;
        bc.postMessage({ d });
      },
      patch: async (k, v) => ((state = { ...state, [k]: v }), bc.postMessage({ d: { [k]: v } })),
      leave: async () => (bc?.close(), (code = state = null)),
      subscribe(fn, ms = 150) {
        let last = "", on = true;
        (async function tick() {
          const r = await this.get(), s = JSON.stringify(r);
          if (s !== last) (last = s), fn(r);
          if (on) setTimeout(tick.bind(this), ms);
        }).call(this);
        return () => (on = false);
      },
    },
  };
}

// The inlined utopia-game.js defines window.utopia everywhere but rejects outside the frame, so outside it the stand-in is ours, not `window.utopia ??=`.
let local;
const u = (name) => (sealed ? window.utopia : (local ??= standalone(name)));
export const ok = (p) => p.catch(() => null);

/** Who am I in a room? A random id for this visit; no account details ever reach a game. */
export const me = { id: rid(), name: new URLSearchParams(location.search).get("as") || `Player ${rid().slice(0, 2).toUpperCase()}` };

/** The game's bridge: save (one slot) and load, score and scores, and a room whose state is one key per player (`put` rewrites only mine). */
export function bridge(name) {
  const b = u(name), saved = slot(b);
  let stop, last = {}, own;
  return {
    save: saved.save,
    load: saved.load,
    score: (v) => ok(b.score(Math.round(v))),
    scores: () => b.scores().catch(() => []),
    /** Host a room: resolves to the invite to send. */
    host: async (onChange) => {
      const invite = await b.room.create();
      stop = b.room.subscribe((r) => onChange((last = r?.state || {}), r), 600);
      return invite;
    },
    join: async (invite, onChange) => {
      await b.room.join(invite);
      stop = b.room.subscribe((r) => onChange((last = r?.state || {}), r), 600);
    },
    /** Write my part of the shared state (64 KB for everyone). The rest is kept as last seen; each player rewrites their own key, so nothing is lost. */
    // The stand-in sends only my key (`patch`): rewriting `last` whole put other players' keys back stale over their newer ones.
    // Two puts close together may reach the room in either order: each writes the newest value (`own`), so the older one can't land last.
    put: (value) => ((own = value), ok(b.room.patch ? b.room.patch(me.id, value) : b.room.get().then((r) => b.room.set({ ...(r?.state ?? last), [me.id]: own })))), // over what the room holds now
    leave: () => (stop?.(), (last = {}), ok(b.room.leave())),
  };
}
