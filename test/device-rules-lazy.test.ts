// @no-shell
// egress.ts alone (the relay code loads no more than that): a device with rules kept allows nothing until rules.ts is there, and relays always (ADR 0172).
import { expect, it, vi } from "vitest";
import { aiAllowed, hostAllowed, permAllowed, relayAllowed } from "@utopia/net/egress";
vi.mock("@utopia/util/switches.json", () => import("./support/switchesOn")); // these features may ship switched off

const ls = new Map<string, string>();
vi.stubGlobal("localStorage", { getItem: (k: string) => ls.get(k) ?? null, key: (i: number) => [...ls.keys()][i] ?? null, get length() { return ls.size; } });
const can = () => [hostAllowed("https://a.com"), permAllowed("camera"), aiAllowed("Claude"), relayAllowed("https://relay.example")];

it("closed while the rules aren't loaded, open on a device without any", () => {
  expect(can()).toEqual([true, true, true, true]);
  ls.set("utopia:rules:shop", "{}");
  expect(can()).toEqual([false, false, false, true]);
});
