// What Settings › Storage warns about before sync fails or data is lost: a relay's size limit close, public Nostr relays as the only copy.
// Pure, so tests drive it with facts; storage.ts says the words.
const SIZE_WARN = 0.7, STALE_BACKUP = 30 * 864e5;
export type Warn = { kind: "size"; pct: number; limit: number } | { kind: "nostr"; backedUp: number };
export type Facts = {
  size: { used: number; limit: number } | null; // the relay's count of the synced data, and its per-write limit
  nostrOnly: boolean; // sync is on, through the public Nostr relays, with no folder or relay of your own beside it
  backupAt: number; // when this device last backed up (0: never)
  now?: number;
};
export function relayWarnings(f: Facts): Warn[] {
  const out: Warn[] = [], now = f.now ?? Date.now();
  if (f.size && f.size.limit > 0 && f.size.used / f.size.limit >= SIZE_WARN) out.push({ kind: "size", pct: Math.round((100 * f.size.used) / f.size.limit), limit: f.size.limit });
  if (f.nostrOnly && !(f.backupAt && now - f.backupAt < STALE_BACKUP)) out.push({ kind: "nostr", backedUp: f.backupAt });
  return out;
}
