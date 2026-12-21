// One invite and one session model (ADR 0043, 0044): old links and codes read as invites, a forged or expired one is refused, presence is never stored.
import { describe, expect, it } from "vitest";
import { sessionDoc, sessionInvite } from "../contracts/schemas";
import { make, pack, read } from "@utopia/runtime/session/invite";
import { docOf, logOf, presence } from "@utopia/runtime/session/session";
import { joinShare, newShare, shareText } from "@utopia/runtime/session/shared";
import { keygen } from "@utopia/spec/sign";

const k = keygen(), base = { secret: k.secret, session: "s1", app: "chess", role: "player" as const, transport: "turn" as const, relay: "http://relay" };
describe("one invite", () => {
  it("is signed, sealed with its code, and reads back to the contract's shape", () => {
    const { text, code, invite } = make(base);
    expect(sessionInvite.safeParse(invite).success).toBe(true);
    expect(text).not.toContain("chess"); // sealed: the relay or a bystander sees neither the app nor the session
    expect(read(text)).toEqual(invite);
    expect(read(text.replace(/^[^~]*/, "utopia-invite:" + code.toLowerCase()))).toEqual(invite); // the code is typed any way
  });
  it("refuses a forged, changed or expired invite", () => {
    const { text, code } = make(base), other = keygen();
    expect(() => read(text.slice(0, -2) + (text.endsWith("00") ? "11" : "00"))).toThrow(/invite/); // a changed byte: it no longer opens
    expect(() => read(text.replace(/^[^~]*/, "utopia-invite:" + code.replace(/^./, (c) => (c === "2" ? "3" : "2"))))).toThrow(/invite/); // another code
    const { invite } = make({ ...base, code }), { from: _, ...rest } = invite;
    expect(() => read(pack(code, { ...invite, role: "owner" }))).toThrow(/invite/); // sealed right, but the signature is over another role
    expect(() => read(pack(code, { ...invite, from: other.key }))).toThrow(/invite/); // claiming someone else's key
    expect(() => read(pack(code, { ...rest, from: k.key, sig: "00" } as never))).toThrow(/invite/);
    expect(() => read(make({ ...base, ttl: -1 }).text)).toThrow(/expired/);
    expect(read(make({ ...base, ttl: -1 }).text, 0).session).toBe("s1");
    expect(() => read("utopia-sync:{}")).toThrow(/share link or invite/);
  });
  it("a share's link is an invite; the old utopia-share link and live code still read", () => {
    const c = newShare("http://relay", "groceries"), j = joinShare(shareText(c));
    expect(shareText(c)).toMatch(/^utopia-invite:/);
    expect([j.code, j.owner, j.app, j.relay, j.role]).toEqual([c.code, c.owner, "groceries", "http://relay", "viewer"]);
    const old = `utopia-share:${JSON.stringify({ relay: "http://relay", code: c.code, app: "groceries", owner: c.owner })}`;
    expect(read(old)).toMatchObject({ legacy: true, from: c.owner, transport: "eventual" });
    expect(joinShare(old)).toMatchObject({ code: c.code, owner: c.owner });
    expect(() => joinShare(make({ ...base }).text)).toThrow("live-play"); // a game invite is not a list's
    expect(read("utopia-live:http://r#ABCD-EFGH-JKMN")).toMatchObject({ legacy: true, session: "ABCDEFGHJKMN", relay: "http://r", transport: "realtime" });
    expect(read("ABCD-EFGH-JKMN").relay).toBeUndefined();
  });
  it("a joiner never learns the owner from a stranger's invite: the owner is who signed it", () => {
    const c = newShare("http://relay", "groceries"), t = shareText({ ...c, key: keygen().secret }); // signed by another device that holds the code
    expect(read(t).from).not.toBe(c.owner);
    expect(joinShare(t).owner).toBe(c.owner); // the owner named inside is the roster's key; the signer is only who handed it over
  });
});
describe("one session", () => {
  it("is the roster, state and log of any kind, and never holds presence", () => {
    const c = newShare("http://relay", "chess"), here = presence(30_000, () => t);
    let t = 1000;
    here.set("m1", { cursor: [1, 2] });
    const part = { members: { m1: { role: "owner" as const, key: c.owner } }, apps: { chess: {} }, data: { chess: { turn: "m1" } } };
    const doc = docOf(c, part, "play", logOf([{ id: "a", sid: "s", n: 1, by: "m1", type: "move", data: "e4" }]));
    expect(sessionDoc.safeParse(doc).success).toBe(true);
    expect(doc).toMatchObject({ kind: "play", transport: "turn", log: [{ seq: 0, by: "m1", kind: "move", data: "e4" }] });
    expect(JSON.stringify(doc)).not.toContain("cursor");
    expect(here.who()).toHaveLength(1);
    t += 31_000;
    expect(here.who()).toEqual([]); // gone with time, nothing kept
    expect(logOf([]).length).toBe(0);
  });
});
