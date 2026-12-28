// What leaves the device only after a yes, and what can be taken back: the QR of an app never sends its data (SEC-1), and a published list can be switched off after its app is gone (SEC-6).
import { readFileSync } from "node:fs";
import { beforeEach, expect, it, vi } from "vitest";
import { fresh, secrets } from "./dataloss/env";
import { parsePackage } from "@utopia/runtime/package";

const file = JSON.parse(readFileSync("apps/habits.utopia.json", "utf8"));
vi.doMock("@utopia/runtime/bundled", async (orig) => ({ ...(await orig<object>()), catalog: async () => [file] }));
const sent = vi.fn(async (..._: unknown[]) => new Response("{}", { status: 200 }));
globalThis.fetch = sent as never;
const copied = vi.fn(async (_: string) => true), said = vi.fn();
vi.doMock("expo-clipboard", () => ({ setStringAsync: copied }));
vi.doMock("@utopia/core/ui", async (orig) => ({ ...(await orig<object>()), toast: said }));
const { library } = await import("@utopia/device/device");
await import("../src/shell/sys/library");
await import("../src/shell/sys/publish");
const { setFormat, stateOf } = await import("@utopia/sync/publish");
const { scope } = await import("../src/shell/capabilities");
const { BRAND } = await import("@utopia/util/brand");
const sys = scope(["library.qr", "publish", "publish.toggle", "publish.again"], true);
const qr = (o: object = {}) => sys.run("library.qr", { id: "habits", ...o });
type Row = { id: string; key: string; title: string; formats: { f: string; label: string; on: boolean }[] };
const lists = () => (sys.state({}) as unknown as { publish: { lists: Row[] } }).publish.lists;

beforeEach(() => { fresh(); sent.mockClear(); library.install(parsePackage(file)); library.save("habits", { habits: [{ id: "h1", name: "SECRET-ROW" }] }); });

it("a big app's QR is its address in the catalog: no share starts, nothing is sent", async () => {
  expect(await qr()).toBe(`https://${BRAND.domain}/app/habits`);
  expect(library.shareOf("habits")).toBeNull();
  expect(sent).not.toHaveBeenCalled();
});
it("an app changed here is not at that address, whatever rev it claims: the person hears how to share it", async () => {
  const was = library.get("habits")!;
  library.install({ ...was, description: "Mine now", utopia: { ...was.utopia, rev: "claimed" } });
  await expect(qr()).rejects.toThrow("Too large for a QR: share it as a link or a file");
  expect(library.shareOf("habits")).toBeNull();
});
it("with data, a big app gives no code until the person starts the live share", async () => {
  expect(await qr({ data: true })).toBe("");
  expect(library.shareOf("habits")).toBeNull();
  expect(sent).not.toHaveBeenCalled();
});
it("a published list stays on the Publish screen after its app is removed, and one switch takes it down", async () => {
  secrets.set("sync", JSON.stringify({ relay: "https://relay.test", code: "x" }));
  await setFormat("habits", "habits", "page", true);
  await setFormat("habits", "habits", "json", true);
  library.remove("habits");
  sent.mockClear();
  expect(lists()).toMatchObject([{ id: "habits", key: "habits", formats: [{ f: "page", label: "Web page, JSON", on: true }] }]);
  await sys.run("publish.toggle", { id: "habits", key: "habits", f: "page", on: false });
  expect(sent.mock.calls.map((c) => (c[1] as { method: string }).method)).toEqual(["DELETE"]); // never the page again, emptied
  expect(stateOf("habits", "habits")).toBeNull();
  expect(lists()).toEqual([]);
});
it("Send again puts a published list's rows as they are now under the same links; a list that isn't public is not sent", async () => {
  secrets.set("sync", JSON.stringify({ relay: "https://relay.test", code: "x" }));
  await sys.run("publish.again", { id: "habits", key: "habits" });
  expect(sent).not.toHaveBeenCalled();
  await setFormat("habits", "habits", "page", true);
  const was = stateOf("habits", "habits");
  library.save("habits", { habits: [{ id: "h1", name: "NEW-ROW" }] });
  sent.mockClear();
  await sys.run("publish.again", { id: "habits", key: "habits" });
  expect(sent.mock.calls.map((c) => [String(c[0]), (c[1] as { method: string }).method])).toEqual([[`https://relay.test/p/${was!.id}`, "PUT"]]);
  expect((sent.mock.calls[0]![1] as { body: string }).body).toContain("NEW-ROW");
  expect(stateOf("habits", "habits")).toEqual(was);
  expect(said).toHaveBeenLastCalledWith("Up to date");
});
it("a share sheet that fails copies the link and says so; one the person closes does nothing", async () => {
  const { Platform } = await import("react-native"), was = Platform.OS, share = vi.fn();
  Platform.OS = "web";
  Object.defineProperty(globalThis.navigator, "share", { configurable: true, value: share });
  const send = () => scope(["library.share"], true).run("library.share", { id: "habits" });
  share.mockRejectedValueOnce(Object.assign(new Error("closed"), { name: "AbortError" }));
  await send();
  expect(copied).not.toHaveBeenCalled();
  share.mockRejectedValueOnce(Object.assign(new Error("not now"), { name: "NotAllowedError" }));
  await send();
  expect(copied).toHaveBeenCalledTimes(1);
  expect(said).toHaveBeenCalledTimes(1);
  Platform.OS = was;
  delete (globalThis.navigator as { share?: unknown }).share;
});
