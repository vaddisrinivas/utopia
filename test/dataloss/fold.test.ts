// The fold (ADR 0043): a guest's pass rides in the signed roster, and a room's log rides in the app's own data. Neither loses what two people wrote, and an older release reads both.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { append, type SessionEvent } from "@utopia/runtime/session/session";
import { joinShare, newShare, passes, passOf, shareText, slice, syncShare, within, type Share, type Slice } from "@utopia/runtime/session/shared";

const lib = (data: unknown) => ({ order: ["room"], apps: { room: { name: "Room", utopia: { id: "room" } } }, data: { room: data }, signers: {} });
describe("a room is one session through the relay", () => {
  let server: { close(): void }, relay = "";
  beforeAll(async () => {
    process.env.RELAY_DIR = mkdtempSync(join(tmpdir(), "fold-"));
    // @ts-expect-error tsx-only script path
    const { relay: r } = await import("../../scripts/relay.mts");
    await new Promise<void>((ok) => r.listen(0, ok));
    relay = `http://127.0.0.1:${(r.address() as { port: number }).port}`;
    server = r;
  });
  afterAll(() => server.close());
  type P = { c: Share; base: Slice; mine: Slice };
  const person = (c: Share, data: unknown): P => ({ c, base: {}, mine: slice(lib(data), "room") });
  const round = async (p: P, members?: Slice["members"]) => {
    p.base = await syncShare(p.c, p.base, { ...p.mine, ...(members && { members }) });
    p.mine = slice(within(lib({}), "room", p.base), "room");
  };
  const log = (p: P) => ((p.base.data?.room as { log: SessionEvent[] }).log ?? []).map((e) => e.kind);

  it("keeps both sides' state and log events when the owner's roster carries the guest's pass", async () => {
    const owner = person(newShare(relay, "room"), { state: { turn: 0 }, log: append([], "o", "set") });
    await round(owner);
    const guest = person(joinShare(shareText(owner.c)), {});
    await round(guest); // knocks
    await round(owner);
    const ask = owner.base.asks![guest.c.me];
    await round(owner, passes(owner.c, { ...owner.base.members, [guest.c.me]: { role: "editor", key: ask.key } }, owner.c.key));
    await round(guest);
    expect(passOf(guest.base, guest.c)).toBeTruthy(); // it arrived, sealed to this device
    expect(guest.base.members?.[guest.c.me]?.role).toBe("editor"); // and the roster still verified: an older release, which ignores `pass`, accepts the same push
    owner.mine.data!.room = { state: { turn: 1 }, log: append(append([], "o", "set"), "o", "set2") };
    guest.mine.data!.room = { log: append([], "g", "join", "", 1) };
    await round(owner);
    await round(guest);
    await round(owner);
    expect(log(owner).sort()).toEqual(log(guest).sort());
    expect(log(owner)).toEqual(expect.arrayContaining(["set", "set2", "join"]));
  });
});
