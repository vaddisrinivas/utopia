import { hexToBytes as unhex, bytesToHex as hex } from "@noble/curves/utils.js";
import { tryParse } from "@utopia/util/json";
import { isObj } from "@utopia/util/obj";
import { cardOf, dec, fresh, hexKeys, listOf, macOf, opened, others, pair, read, recCard, room, unwrap, type Ring287, type Rooms, type State } from "./keybox";
import { devicesOf, EMPTY, first, hashOf, nameKey, type Question } from "./members";

// What 2.8.7 left: its list is read once and carried over, and as long as a device that stayed on it may have removed one, a later list is a question too.
export const before287 = (key: string, r?: Ring287) => { const b = opened(unhex(key), r?.hist); return b ? hexKeys(tryParse<unknown>(dec.decode(b), [])) : []; };
export const isRing = (r: unknown): r is Ring287 => isObj(r) && typeof r.epoch === "number" && isObj(r.devices);
export const genuine287 = (key: string, r: Ring287) => { try { return r.mac === macOf(unhex(key), { epoch: r.epoch, devices: r.devices, trail: r.trail, hist: r.hist }); } catch { return false; } };
/** Its list as first entries, proven with the content key: each device that updates makes the same ones. */
const firsts = (key: string, r: Ring287) => Object.entries(r.devices).map(([id, d]) => first(unhex(key), d.rec ? recCard(d.pub, "") : { id, name: String(d.name).slice(0, 40), pub: d.pub, sign: d.tok ?? "" }, d.added));
type State287 = { code: string; id: string; secret: string; name: string; key?: string; epoch?: number; ring?: Ring287; old?: string[]; revoked?: true };
const made = new WeakMap<object, State>();
/** This device's state, carried over when 2.8.7 wrote it. */
export function current(raw: State | State287 | null): State | null {
  if (!raw || "v" in raw) return raw as State | null;
  const had = made.get(raw);
  if (had) return had;
  const { code, id, secret, name, key, ring } = raw, now = key && ring ? carried({ ...fresh(code, name), id, secret, key, old: raw.old ?? [], all: true }, key, ring) : { ...fresh(code, name), old: [...(key ? [key] : []), ...(raw.old ?? [])], ...(raw.revoked && { id, secret, revoked: true as const }) };
  made.set(raw, now);
  return now;
}
/** `st` on this 2.8.7 list. */
export function carried(st: State, key: string, ring: Ring287, now = 0): State {
  const entries = firsts(key, ring).filter((e) => e.card.id !== st.id);
  const own = first(unhex(key), { ...cardOf(st), name: ring.devices[st.id]?.name ?? st.name }, ring.devices[st.id]?.added ?? now), old = [...new Set([...st.old, ...(st.key ? [st.key] : []), ...before287(key, ring)])].filter((k) => k !== key);
  return { ...st, key, old, past: old.map((k) => nameKey(unhex(k))), book: { ...EMPTY, first: [own, ...entries] }, f: [], v287: ring, from287: undefined, ask: undefined, ...(ring.epoch > 1 && { ended: true as const }) };
}
/** A later list a 2.8.7 device left for this one, that grew out of the key it holds; without `ring`, one that proves this device was removed. */
export async function later287(st: State, io: Rooms): Promise<{ by: string; ring: Ring287; key?: string } | undefined> {
  const was = st.v287!, boxes = [{ by: "", s: room(st.code, "ring") }, ...others(st).map((d) => ({ by: d.id, s: pair(st, d.pub, d.id, st.id, "notice") }))], found: { by: string; ring: Ring287; key?: string }[] = [];
  for (const { by, s } of boxes) {
    const r = (await read(io(s), s)).v;
    if (!isRing(r) || r.epoch <= was.epoch) continue;
    try {
      const key = hex(unwrap(st.secret, r.devices[st.id].wrap, `${r.epoch}:${st.id}`));
      if (genuine287(key, r) && before287(key, r).includes(st.key!)) found.push({ by, ring: r, key });
    } catch { if (r.trail?.some((t) => t.epoch > was.epoch && t.gone.includes(st.id) && t.from.includes(macOf(unhex(st.key!), { epoch: t.epoch, gone: t.gone })))) found.push({ by, ring: r }); }
  }
  return found.sort((a, b) => b.ring.epoch - a.ring.epoch || b.by.length - a.by.length)[0];
}
export const ask287 = (st: State, l: { by: string; ring: Ring287 }): Question => {
  const gone = devicesOf(listOf(st)).filter((d) => st.v287!.devices[d.id] && !l.ring.devices[d.id]).map(({ id, name }) => ({ id, name }));
  return { by: l.by || "287", name: listOf(st).get(l.by)?.name ?? "", gone, at: Math.max(0, ...Object.values(l.ring.devices).map((d) => d.seen)), me: gone.some((g) => g.id === st.id), outs: [`287:${hashOf(l.ring)}`], ...(st.no.includes(l.by || "287") && { no: true as const }) };
};
/** After the yes: this device with the key and everyone on that list, beside whoever joined here since. The removal itself is made again from it, signed, so all others can follow (devicekeys.ts). */
export function joined287(st: State, ring: Ring287): State {
  const key = hex(unwrap(st.secret, ring.devices[st.id]!.wrap, `${ring.epoch}:${st.id}`)), then = carried(st, key, ring), has = new Set(st.book.first.map((e) => e.card.id));
  return { ...then, book: { ...st.book, first: [...st.book.first, ...then.book.first.filter((e) => !has.has(e.card.id))] } };
}
