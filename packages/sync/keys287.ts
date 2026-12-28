import { hexToBytes as unhex } from "@noble/curves/utils.js";
import { tryParse } from "@utopia/util/json";
import { isObj } from "@utopia/util/obj";
import { cardOf, dec, fresh, hexKeys, macOf, opened, recCard, type Ring287, type State } from "./keybox";
import { EMPTY, first, nameKey } from "./members";

// What 2.8.7 left, read for two things a device on 2.8.9 may still hold (ADR 0198): this device's own part, if no round has written it anew since, and what a recovery key printed then opens.
export const before287 = (key: string, r?: Ring287) => { const b = opened(unhex(key), r?.hist); return b ? hexKeys(tryParse<unknown>(dec.decode(b), [])) : []; };
export const isRing = (r: unknown): r is Ring287 => isObj(r) && typeof r.epoch === "number" && isObj(r.devices);
export const genuine287 = (key: string, r: Ring287) => { try { return r.mac === macOf(unhex(key), { epoch: r.epoch, devices: r.devices, trail: r.trail, hist: r.hist }); } catch { return false; } };
/** Its list as first entries, proven with the content key: each device that updates makes the same ones. */
const firsts = (key: string, r: Ring287) => Object.entries(r.devices).map(([id, d]) => first(unhex(key), d.rec ? recCard(d.pub, "") : { id, name: String(d.name).slice(0, 40), pub: d.pub, sign: d.tok ?? "" }, d.added));
type State287 = { code: string; id: string; secret: string; name: string; key?: string; epoch?: number; ring?: Ring287; old?: string[]; revoked?: true };
/** 2.8.8 and 2.8.9 asked about a removal made on 2.8.7 and sent nothing until the answer: the removed device may be a stolen one that still has the key. Nobody can answer any more, so this device ends as a removed one does: it sends nothing, keeps its data, and asks to join again. */
const asked287 = (st: State): State => (st.ask?.some((q) => q.outs.some((o) => o.startsWith("287:"))) ? { ...st, ask: undefined, revoked: true, key: undefined, old: [...new Set([...(st.key ? [st.key] : []), ...st.old])] } : st);
const made = new WeakMap<object, State>();
/** This device's state, carried over when 2.8.7 wrote it. */
export function current(raw: State | State287 | null): State | null {
  if (!raw) return null;
  if ("v" in raw) return asked287(raw as State);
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
  return { ...st, key, old, past: old.map((k) => nameKey(unhex(k))), book: { ...EMPTY, first: [own, ...entries] }, f: [], ask: undefined, ...(ring.epoch > 1 && { ended: true as const }) };
}
