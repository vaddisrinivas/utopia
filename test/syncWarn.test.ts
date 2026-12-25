// @no-shell
import { relayWarnings } from "@utopia/sync/syncWarn";

const DAY = 864e5, MB = 1 << 20;
describe("what Storage warns about", () => {
  const f = { size: null, nostrOnly: false, backupAt: 0, now: 100 * DAY };
  it("says nothing when all is well", () => expect(relayWarnings(f)).toEqual([]));
  it("warns from 70% of the relay's limit, with the percentage", () => {
    expect(relayWarnings({ ...f, size: { used: 5 * MB, limit: 8 * MB } })).toEqual([]); // 62%
    expect(relayWarnings({ ...f, size: { used: 6 * MB, limit: 8 * MB } })).toEqual([{ kind: "size", pct: 75, limit: 8 * MB }]);
    expect(relayWarnings({ ...f, size: { used: 9 * MB, limit: 8 * MB } })[0]).toMatchObject({ kind: "size", pct: 113 });
  });
  it("warns when public Nostr relays are the only copy and there is no recent backup", () => {
    expect(relayWarnings({ ...f, nostrOnly: true })).toEqual([{ kind: "nostr", backedUp: 0 }]);
    expect(relayWarnings({ ...f, nostrOnly: true, backupAt: 60 * DAY })).toEqual([{ kind: "nostr", backedUp: 60 * DAY }]); // 40 days old
    expect(relayWarnings({ ...f, nostrOnly: true, backupAt: 90 * DAY })).toEqual([]);
  });
  it("is quiet for a relay of your own or a folder (nostrOnly false)", () => expect(relayWarnings({ ...f, backupAt: 0 })).toEqual([]));
});
