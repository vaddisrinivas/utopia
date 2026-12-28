import * as crdt from "@utopia/runtime/session/crdt";
import { space, syncCrdt, type Space } from "@utopia/runtime/session/sync";
import { syncFolder as round, type Snapshot, type Store } from "@utopia/sync/folder";

/** One folder round as a device with the old base model: its store is seeded from `base`, its edits since go in. Returns the merged snapshot. */
export async function syncFolder(s: Store, mine: Snapshot, base: unknown): Promise<Snapshot> {
  const b = base ?? {}, store = crdt.seed(b);
  crdt.edit(store, b, mine);
  await round(s, store, b);
  return crdt.snapshot(store) as Snapshot;
}

/** One relay round as a device with a base (the old test shape): returns the merged snapshot. */
export async function syncOnce(relay: Parameters<typeof syncCrdt>[0], code: string, base: unknown, mine: unknown, s: Space = space(code), seen?: Parameters<typeof syncCrdt>[3]) {
  const store = crdt.seed(base);
  crdt.edit(store, base, mine);
  await syncCrdt(relay, s, store, seen);
  return crdt.snapshot(store);
}
/** Two devices' snapshots against their common base, merged as the engine merges them (theirs edited at the same moment). */
export function mergeSnapshots(base: unknown, mine: unknown, theirs: unknown) {
  const a = crdt.seed(base), b = crdt.seed(base);
  crdt.edit(a, base, mine);
  crdt.edit(b, base, theirs);
  crdt.take(a, crdt.wire(b));
  return crdt.snapshot(a);
}
