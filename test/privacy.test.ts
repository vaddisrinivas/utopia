// @no-shell
// The Privacy view's data assembly (N15): one app's reads, its connector/MCP calls, the accounts it reached, and its live share.
import { describe, expect, it } from "vitest";
import { appPrivacy, type ConnCall } from "@utopia/runtime/connectors";

const calls: ConnCall[] = [
  { app: "notes", account: "notion", op: "search", at: 3, ok: true },
  { app: "money", account: "stripe", op: "charge", at: 2, ok: false }, // another app
  { app: "notes", account: "notion", op: "page", at: 1, ok: false },
  { app: "notes", account: "github.me", op: "me", at: 0, ok: true },
];

describe("appPrivacy", () => {
  it("keeps only this app's calls, newest-first order preserved, with its distinct accounts", () => {
    const p = appPrivacy("notes", { web: 2 }, calls, null);
    expect(p.calls.map((c) => c.op)).toEqual(["search", "page", "me"]); // money's charge dropped, order kept
    expect(p.accounts).toEqual(["notion", "github.me"]); // distinct, first-seen order
    expect(p.reads).toEqual({ web: 2 });
    expect(p.share).toBeNull();
  });

  it("passes the share facts through and never invents calls", () => {
    const p = appPrivacy("solo", {}, calls, { role: "owner", relay: "https://r.example", members: 3 });
    expect(p.calls).toEqual([]);
    expect(p.accounts).toEqual([]);
    expect(p.share).toEqual({ role: "owner", relay: "https://r.example", members: 3 });
  });
});
