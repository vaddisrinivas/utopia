import { vi } from "vitest";
import * as crdt from "@utopia/runtime/session/crdt";
import { DATA_VERSION, type UtopiaPackage } from "@utopia/runtime/package";
import { open } from "./families";

type App = ReturnType<typeof open>;
let clock = 0;
/** A clock of the test's own (`vi.useRealTimers` ends it); `later` is a minute on. */
export const startClock = () => { vi.useFakeTimers({ toFake: ["Date"] }); clock = Date.parse("2026-12-23T09:00:00Z"); vi.setSystemTime(clock); };
export const later = () => vi.setSystemTime(clock += 60_000);

/** Two devices start from the same data, each works without a connection, then they sync: `first` is the one whose changes travel first. What both show then. */
export async function apart<T>(pkg: UtopiaPackage, start: object, work: [who: 0 | 1, does: (a: App) => Promise<unknown>][], read: (a: App, open: { path: string; other: string; keep: string }[]) => T, first: 0 | 1, ran = [pkg, pkg]): Promise<[T, T]> {
  const as = (i: number) => crdt.identify(`till-${i}`, `Till ${i + 1}`);
  const id = pkg.utopia.id, base = { data: { [id]: start } } as never, stores = [crdt.load(), crdt.load()];
  as(0); crdt.edit(stores[0], {} as never, base); const sent = crdt.own(stores[0]); as(1); crdt.take(stores[1], sent as never);
  stores.forEach((s, i) => { as(i); stores[i] = crdt.load(crdt.own(s).crdt as never); }); // both hold it as synced
  const apps = ran.map((p) => open(p, structuredClone(start))); // `ran`: the version of the app each device had while apart; both read with `pkg`
  for (const [who, does] of work) { later(); await does(apps[who]); }
  const lists = [...new Set([...Object.keys(pkg.utopia.lists ?? {}), ...Object.keys(start)])], v = (a: App) => a.at<number | undefined>(DATA_VERSION); // saved with the data, or the upgrade runs again;
  apps.forEach((a, i) => (as(i), crdt.edit(stores[i], base, { data: { [id]: { ...(v(a) ? { [DATA_VERSION]: v(a) } : {}), ...Object.fromEntries(lists.map((l) => [l, a.rows(l)])) } } } as never)));
  const second = (1 - first) as 0 | 1;
  as(first); const one = crdt.own(stores[first]); as(second); crdt.take(stores[second], one as never); const two = crdt.own(stores[second]); as(first); crdt.take(stores[first], two as never);
  later();
  return stores.map((s) => read(open(pkg, (crdt.snapshot(s) as unknown as { data: Record<string, object> }).data[id]), crdt.open(s) as never)) as [T, T];
}
