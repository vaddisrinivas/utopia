// @vitest-environment jsdom
// Settings › Storage as a system app: the choices show their panels, and the relay panel's code, pairing and sync work.
import { expect, it, vi } from "vitest";

for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));
vi.doMock("expo", () => ({ requireOptionalNativeModule: () => null }));
const push = vi.fn();
vi.doMock("expo-router", () => ({ router: { push, replace: vi.fn(), canDismiss: () => false } }));
const { storage } = await import("../src/shell/sys/storage");
const { common } = await import("../src/shell/sys/kit");
const { parsePackage } = await import("@utopia/runtime/package");
const { AppRuntime } = await import("@utopia/runtime/runtime");
const { library } = await import("@utopia/device/device");
const { asLink } = await import("@utopia/runtime/session/findcode");
const { BRAND } = await import("@utopia/util/brand");

it("shows each place's panel and runs the relay's ops", async () => {
  const rt = new AppRuntime(parsePackage(storage.app, true), undefined, {
    sys: () => ({ ...common(), storage: storage.state!() as never }),
    native: async (k, a) => storage.ops![k.split(".")[2]]((a ?? {}) as never),
  });
  const d = () => rt.data as Record<string, unknown[]>, act = (name: string, context = {}) => rt.onAction({ action: { name, context } } as never);
  expect([d().pick, d().deviceOn.length, d().relayOn, d().googleOn, d().folderOn]).toEqual(["device", 1, [], [], []]);
  expect((storage.state!() as { inUse: string }).inUse).toBe("This device only: sync is off, nothing has left it");
  await act("choose", { id: "folder" });
  expect([d().deviceOn, d().folderOn.length, d().moreOn]).toEqual([[], 1, []]);
  await act("more");
  expect(d().moreOn).toHaveLength(1);
  await act("choose", { id: "google" });
  expect(d().googleOn).toHaveLength(1);
  expect(storage.state!()).toMatchObject({ noClient: [{}], hasClient: false, signedOut: [{}], locked: [], signedIn: [] });
  await rt.run([{ set: "/gclient", to: '{"web":{"client_id":"123456789012345.apps.googleusercontent.com"}}' }], {});
  await act("client");
  expect([d().gclient, (storage.state!() as { mine: unknown[] }).mine.length]).toEqual(["", 1]);
  await act("clientDrop");
  expect(storage.state!()).toMatchObject({ mine: [] });
  await act("choose", { id: "relay" });
  expect([d().folderOn, d().relayOn.length, d().cantPair, d().canPair.length, d().rmoreOn]).toEqual([[], 1, [], 1, []]); // nostr and your code, ready to pair
  expect(d().relay).toBe("nostr");
  await act("rmore");
  expect(d().rmoreOn).toHaveLength(1);
  await act("scan");
  expect(push).toHaveBeenCalledWith("/scan");
  await rt.run([{ set: "/relay", to: "" }], {});
  await act("relaySync");
  expect(d().rstate).toBe("Sync off");
  await rt.run([{ set: "/relay", to: " http://pi:8787 " }], {});
  await act("newCode");
  expect(d().code).toMatch(/^\w{4}(-\w{4})+$/);
  expect(d().canPair).toHaveLength(1);
  await act("pair");
  expect(d().pairText).toBe(asLink(`utopia-sync:${JSON.stringify({ relay: "http://pi:8787", code: d().code })}`, BRAND.domain)); // LNK-C: the pairing code is an https link
  await act("dav");
  expect(d().fstate).toBe("Not connected");
  await rt.run([{ set: "/dav", to: "not a url" }], {});
  await act("dav");
  expect(d().fstate).toBe("✗ That isn't a web address");
  expect(library.syncConfig()).toBeNull();
  expect(storage.state!({ only: "relay" })).toMatchObject({ whole: [], only: [{}] }); // the welcome's pair step
});

it("a code nobody was found under stays in its field with a way back beside it, and one tap puts the code in use there again", async () => {
  const rt = new AppRuntime(parsePackage(storage.app, true), undefined, { sys: () => ({ ...common(), storage: storage.state!() as never }), native: async (k, a) => storage.ops![k.split(".")[2]]((a ?? {}) as never) }), d = () => rt.data as Record<string, unknown>, act = (name: string) => rt.onAction({ action: { name, context: {} } } as never);
  localStorage.setItem("utopia:syncAt", "5"); const mine = library.vaultCode(), real = globalThis.fetch; globalThis.fetch = (async () => Response.json({ rev: 0, blob: null })) as never;
  try { await rt.run([{ set: "/relay", to: "http://pi:8787" }, { set: "/code", to: "typed-wrong-1234" }], {}); await act("relaySync"); } finally { globalThis.fetch = real; localStorage.removeItem("utopia:syncAt"); }
  expect(d().rstate).toMatch(/^✗ No other device was found under this sync code\. .*sync the other device first/); expect(d().rstate).not.toContain("typed-wrong"); expect([d().code, library.vaultCode()]).toEqual(["typed-wrong-1234", mine]); expect(storage.state!()).toMatchObject({ refused: [{}] });
  await act("oldCode"); expect([d().code, d().rstate]).toEqual([mine, ""]); expect(storage.state!()).toMatchObject({ refused: [] });
});

it("Pair hands on the code in use, not a refused one still in the field, nor one typed and never looked at", async () => {
  const mine = library.vaultCode(); library.setSync({ relay: "http://pi:8787", code: mine }); localStorage.setItem("utopia:syncAt", "5"); // before the screen opens: this device already syncs
  const rt = new AppRuntime(parsePackage(storage.app, true), undefined, { sys: () => ({ ...common(), storage: storage.state!() as never }), native: async (k, a) => storage.ops![k.split(".")[2]]((a ?? {}) as never) }), d = () => rt.data as Record<string, unknown>, act = (name: string) => rt.onAction({ action: { name, context: {} } } as never);
  const real = globalThis.fetch, qr = asLink(`utopia-sync:${JSON.stringify({ relay: "http://pi:8787", code: mine })}`, BRAND.domain); globalThis.fetch = (async () => Response.json({ rev: 0, blob: null })) as never;
  try {
    await rt.run([{ set: "/relay", to: "http://typo:8787" }, { set: "/code", to: "typed-wrong-1234" }], {}); await act("pairStart"); expect(d().pairText).toBe(qr);
    await act("relaySync"); expect(d().rstate).toMatch(/^✗ No other device/); await act("pairStart"); expect([d().code, d().pairText]).toEqual(["typed-wrong-1234", qr]); await act("pair"); expect(d().pairText).toBe(qr);
  } finally { globalThis.fetch = real; library.setSync(null); localStorage.removeItem("utopia:syncAt"); }
});

describe("trust wording and defaults (APPFIX4)", () => {
  it("a weak code is refused for the public relay before sync is set up; the default order has no nostr", async () => {
    const said = await storage.ops!.relaySync({ relay: "nostr", code: "abc" } as never);
    expect(String(said)).toMatch(/Nothing was sent/);
    expect(library.syncConfig()).toBeNull();
    expect(library.routes()).not.toContain("nostr");
  });
  it("the sync code field is masked and the backup copy does not promise sealed secrets", async () => {
    const { readFileSync } = await import("node:fs");
    expect(readFileSync("apps/system/storage.utopia.json", "utf8")).toMatch(/"id": "code",\s*"component": "TextField",\s*"variant": "obscured"/);
    const { en } = await import("../src/shell/strings/en");
    expect(en["backup.about"]).not.toMatch(/sealed/);
  });
});
