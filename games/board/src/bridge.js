// Thin adapter over Utopia's game bridge (ADR 0026, src/games/utopia-game.js): window.utopia.save / load / score / scores / room.
// The real API (every call a promise):
//   utopia.save(data) / load()      one slot, 1 MB          utopia.score(value) / scores()   higher is better
//   utopia.room.create() -> invite  utopia.room.join(invite)  utopia.room.get() -> { state, people, host, waiting } | null
//   utopia.room.set(state)          replaces the shared state (an object, 64 KB)   utopia.room.subscribe(fn, ms) -> stop
// A room is one shared document; every device merges what it reads with what it holds (mergeRooms), so two writes at once never lose a move.
// Outside Utopia (the file opened on its own) we run standalone: save in localStorage, rooms in memory, shared across tabs of one browser through BroadcastChannel.
// `?lag=ms` simulates a slow relay; `?as=Name` names this player.
import { slot } from "../../shared/slot.js";
import { mergeRooms } from "./room.js";

/** Utopia's bridge, only when this page really is inside Utopia's frame (the shim is there but its calls reject elsewhere). */
const host = () => (typeof window !== "undefined" && window.utopia && window.parent !== window ? window.utopia : undefined);
const params = typeof location !== "undefined" ? new URLSearchParams(location.search) : new URLSearchParams();
const LAG = Number(params.get("lag")) || 0;
const rid = () => Math.random().toString(36).slice(2, 10);
const guest = (id) => "Guest " + id.slice(-3).toUpperCase();

const self = (() => {
  let id;
  try {
    id = sessionStorage.getItem("bi.id");
    if (!id) sessionStorage.setItem("bi.id", (id = "p" + rid()));
  } catch {
    id = "p" + rid(); // sealed: no storage; a returning player gets their id back from the save (adopt)
  }
  return { id, name: params.get("as") || guest(id) };
})();

/** Who am I on this device? One object, so a later `adopt` is seen by everything holding it. */
export const identity = () => self;
/** Inside Utopia the id lives in the save, so a reload is the same player in the same seat. */
export function adopt(saved) {
  if (host() && typeof saved?.me === "string" && /^p[a-z0-9]{4,12}$/.test(saved.me)) {
    self.id = saved.me;
    if (!params.get("as")) self.name = guest(self.id);
  }
}

const saved = slot({ load: async () => host().load(), save: (data) => host().save(data) }, ["solo"]);
const LS = "beacon-isles.save";
export const save = async (data) => {
  const u = host();
  if (u) return saved.save(data);
  try {
    localStorage.setItem(LS, JSON.stringify(data));
  } catch {
    /* private mode */
  }
};
export const load = async () => {
  const u = host();
  if (u) return saved.load();
  try {
    return JSON.parse(localStorage.getItem(LS) || "null");
  } catch {
    return null;
  }
};
export const score = async (value, meta = {}) => {
  const u = host();
  if (u) return u.score(value);
  window.dispatchEvent(new CustomEvent("bi-score", { detail: { value, meta } }));
};
/** The shared rating list: [{ name, value, at, me }], empty outside Utopia. */
export const scores = async () => (host() ? host().scores() : []);

export const standalone = () => !host();

// In-memory rooms for the standalone fallback (shared with other tabs through BroadcastChannel).
const mem = new Map();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const canon = (v) => JSON.stringify(v, (_, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x)); // key order is not meaning
const same = (a, b) => canon(a) === canon(b);

/** The room this device is already in (Utopia keeps it across reloads), as its document, or null. Standalone has none to find. */
export async function currentRoom() {
  const u = host();
  const r = u && (await u.room.get().catch(() => null));
  return r?.state?.id ? r.state : null;
}

/**
 * Open a room. Standalone: `ref` is the room's code. In Utopia: `init` (a new room's document) creates one and makes its invite;
 * otherwise `ref` is the invite to join, or empty to come back to the room this device is already in.
 * Returns { id, me, get(), update(fn), subscribe(cb), invite(), close() }, where get() is null when nothing was found.
 * update(fn): read-modify-write; the result is merged with mergeRooms so a concurrent write never loses a move.
 */
export async function openRoom(ref, init, me = identity()) {
  const u = host();
  const listeners = new Set();
  let doc;
  let invite = "";
  let handle;
  const emit = () => listeners.forEach((f) => f(doc));
  const adoptDoc = (incoming) => {
    const merged = mergeRooms(doc, incoming) || incoming;
    if (!same(merged, doc)) {
      doc = merged;
      emit();
    }
    return merged;
  };
  if (u) {
    let remote = null; // what the room held when we last looked
    let timer;
    let stopped = false;
    // Push what we hold when the room lacks it. A joiner is not let in until the host looks (set rejects until then): try again, quietly.
    const push = async () => {
      clearTimeout(timer);
      if (stopped || !doc || same(doc, remote)) return;
      try {
        await u.room.set(doc);
        remote = doc;
      } catch {
        timer = setTimeout(push, 1500);
      }
    };
    const seen = (r) => {
      if (!r?.state?.id) return;
      remote = r.state;
      adoptDoc(r.state);
      void push();
    };
    if (init) {
      invite = await u.room.create();
      doc = init;
      await u.room.set(doc);
      remote = doc;
    } else {
      if (ref) await u.room.join(ref);
      const until = Date.now() + 60000; // the host lets a newcomer in the next time it looks, a second or two
      for (let r = await u.room.get(); !r?.state?.id && Date.now() < until; r = await u.room.get()) await sleep(700);
      const r = await u.room.get();
      if (r?.state?.id) doc = r.state;
      remote = doc;
      if (r?.host) invite = await u.room.create().catch(() => ""); // the host's own invite, again
    }
    const stop = u.room.subscribe(seen);
    handle = {
      set: async (next) => {
        doc = next;
        await push();
      },
      close: () => {
        stopped = true;
        clearTimeout(timer);
        stop();
      },
      leave: () => (handle.close(), u.room.leave().catch(() => undefined)), // stop first: the next room must not get this one's document
    };
  } else {
    let bc;
    try {
      bc = new BroadcastChannel("beacon-isles:" + ref);
    } catch {
      bc = null;
    }
    const existing = mem.get(ref);
    doc = existing || init;
    if (doc) mem.set(ref, doc);
    if (bc) {
      bc.onmessage = (e) => {
        const incoming = e.data;
        if (incoming === "hello") {
          if (doc) bc.postMessage(doc);
        } else setTimeout(() => adoptDoc(incoming), LAG);
      };
      bc.postMessage("hello");
      const until = Date.now() + 8000 + LAG * 2; // a slow relay is normal here
      let n = 0;
      while (!doc && Date.now() < until) {
        await sleep(40);
        if (++n % 10 === 0 && !doc) bc.postMessage("hello"); // a quiet room may need a nudge
      }
    }
    handle = {
      set: async (next) => {
        if (bc) setTimeout(() => bc.postMessage(next), LAG);
      },
      close: () => bc && bc.close(),
    };
  }
  return {
    id: doc?.id ?? ref,
    me,
    get: () => doc,
    subscribe(cb) {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    /** fn(doc) -> next doc (or null for "no change"). Returns the doc after merging. */
    async update(fn) {
      const next = fn(doc);
      if (!next) return doc;
      doc = mergeRooms(doc, next);
      mem.set(doc.id, doc);
      emit();
      await handle.set(doc);
      return doc;
    },
    /** What to send a friend: Utopia's invite, or this page's link when standalone. */
    invite: () => invite,
    close: () => handle.close(),
    /** Stop being in the room (Utopia forgets it; standalone just closes). */
    leave: () => (handle.leave ? handle.leave() : handle.close()),
  };
}

export const newCode = () => {
  const a = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let s = "";
  for (let i = 0; i < 4; i++) s += a[Math.floor(Math.random() * a.length)];
  return "TIDE-" + s;
};

/** Utopia's live play (ADR 0032: phones and other screens as controllers), when this page runs inside Utopia on a device that has it. */
export const live = () => host()?.live;
