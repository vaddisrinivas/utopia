// @no-shell
// An invite travels as an https link (secret in the fragment) and failures say what is wrong.
import { describe, expect, it } from "vitest";
import { make, read } from "@utopia/runtime/session/invite";
import { joinShare, newShare, shareLink, shareText } from "@utopia/runtime/session/shared";
import { codeOf } from "@utopia/runtime/onebox";

const text = () => shareText(newShare("http://relay", "groceries"));
describe("https join link", () => {
  it("wraps the invite in the fragment and reads back through read/joinShare/codeOf", () => {
    const c = newShare("http://relay", "groceries"), t = shareText(c), l = shareLink(c, "apps.example.com");
    expect(l.startsWith("https://apps.example.com/open#utopia-invite:")).toBe(true);
    expect(new URL(l).search).toBe("");
    expect(read(l).relay).toBe("http://relay");
    expect(joinShare(l).app).toBe("groceries");
    expect(codeOf(l)).toBe("share");
    expect(codeOf(t)).toBe("share");
  });
});
describe("honest join errors", () => {
  const mk = (o: object) => make({ secret: "11".repeat(32), session: "o.c", app: "a", role: "viewer", transport: "eventual", ...o }).text;
  it("no relay", () => expect(() => joinShare(mk({}))).toThrow("no relay: ask the sender to set one in People"));
  it("wrong transport", () => expect(() => joinShare(mk({ relay: "r", transport: "realtime" }))).toThrow("live-play"));
  it("mangled", () => expect(() => joinShare("utopia-invite:AAAA-BBBB-CCCC~zz")).toThrow("part of it is missing or mistyped"));
});
