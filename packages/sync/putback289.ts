import { devId, makerAt, offered, tables, type Conflict, type Content } from "@utopia/runtime/session/crdt";

type Lib = { apps?: Record<string, unknown>; data?: Record<string, unknown> };
/**
 * 2.8.8 and 2.8.9 don't note that an app was put back, so an entry deleted in it afterwards, and before the update, reads as one this device never had, and comes back. In the first round after the update
 * (`had`: the store before it, where this device's row has no version yet) each such entry is asked about. Only one made on this device, which surely showed it: another may never have been seen here.
 * `base`: what was last synced; `now`: all merged; `skip`: an app under a lock, or one this version saw removed or put back.
 */
export function backUnasked(had: Content | undefined, base: Lib, mine: Lib, now: Lib, skip: (id: string) => boolean): Conflict[] {
  const me = tables(had ?? {}).d?.[0][devId()]?.[0];
  if (!had || !me?.n || me.v) return [];
  return Object.keys(mine.apps ?? {}).filter((id) => !base.apps?.[id] && now.data?.[id] && !skip(id)).flatMap((id) => {
    const part = (l: Lib) => ({ data: { [id]: l.data?.[id] ?? {} } }), here = new Set(offered(part(mine), {}).map((c) => c.row));
    return offered(part(mine), part(now), (r, k) => !here.has(r) && makerAt(had, r, k) === devId());
  });
}
