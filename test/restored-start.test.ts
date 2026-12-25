// @vitest-environment jsdom
// A phone put back from a backup, started without a layout (a widget, a notification, the background; ADR 0172): the shell's own import of the guard never runs there.
import { expect, it, vi } from "vitest";
import { keygen, sign } from "@utopia/spec/sign";
import { takeRules } from "@utopia/net/manage";
import { mayOpen, unasked } from "@utopia/net/rules";
const phone = vi.hoisted(() => ({ kept: new Set<string>(), file: "../packages/net/secrets.ts" })), OWN = "a".repeat(32);
vi.mock("@utopia/native/deviceModule", () => ({ driver: { device: () => ({ asked: (ws: string) => phone.kept.has(ws), setAsked: (ws: string) => void phone.kept.add(ws) }) } }));
vi.mock("@utopia/net/secrets", () => import(phone.file)); // the phone's own file, not the browser's
vi.mock("expo-secure-store", () => ({ WHEN_UNLOCKED_THIS_DEVICE_ONLY: 6, getItem: (k: string) => (k === "utopia.asked" ? OWN : null) }));
vi.mock("@utopia/util/platform", async (o) => ({ ...(await o<object>()), isWeb: () => false }));
vi.mock("@utopia/util/switches.json", () => import("./support/switchesOn"));
vi.mock("@utopia/native/device", () => ({})); // the phone's own parts: only what else the library loads counts here
vi.mock("@utopia/native/mediaNative", () => ({}));

it("without the guard a phone is shut for workplace apps; the library brings the guard, and that reads the answer", async () => {
  const owner = keygen(), r = { v: 1, ws: "shop", wsName: "Shop", by: "Asha", to: "m1", n: 1, group: "g", name: "Staff", holds: ["till"], limits: { scope: "workspace" } };
  expect(takeRules(sign(r as never, owner.secret), owner.key, "m1")).toBe("");
  localStorage.setItem("utopia:ws:shop", JSON.stringify({ id: "shop", apps: ["till"] }));
  const now = () => [mayOpen("till"), unasked("till"), mayOpen("diary"), unasked("diary")];
  expect(now()).toEqual([false, true, true, false]);
  await import("@utopia/device/nativeExports"); // what device.ts loads, whoever starts it
  expect(now()).toEqual([false, true, true, false]); // no answer yet
  phone.kept.add(`shop.${OWN}`);
  expect(now()).toEqual([true, false, true, false]);
});
