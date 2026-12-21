// pickFile text:true: a file over 1 MB gives a named UserError (size, limit, next step), never a silent cut.
import { expect, it, vi } from "vitest";
const auto = () => new Proxy({} as Record<string, unknown>, { get: (t, k) => (typeof k !== "string" || k === "then" ? undefined : (t[k] ??= vi.fn(async () => undefined))) });
for (const m of ["expo-audio", "expo-battery", "expo-brightness", "expo-device", "expo-keep-awake", "expo-localization", "expo-media-library", "expo-network", "expo-print", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-constants", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech", "expo-modules-core"]) vi.doMock(m, () => auto());
vi.doMock("expo-document-picker", () => ({ getDocumentAsync: vi.fn(async () => ({ canceled: false, assets: [{ uri: "blob:big", name: "big.csv" }] })) }));
const { native } = await import("@utopia/native/device");
const { UserError } = await import("@utopia/util/say");

it("a 2 MB text file throws a UserError naming size and limit", async () => {
  globalThis.fetch = vi.fn(async () => new Response("x".repeat(2_000_000))) as unknown as typeof fetch;
  const e = await native("pickFile", { text: true }, "t").catch((x: unknown) => x);
  expect(e).toBeInstanceOf(UserError);
  expect((e as Error).message).toMatch(/2 MB.*limit is 1 MB/);
});
it("a file under the limit comes back whole", async () => {
  globalThis.fetch = vi.fn(async () => new Response("a,b\n1,2")) as unknown as typeof fetch;
  expect(await native("pickFile", { text: true }, "t")).toEqual({ name: "", text: "a,b\n1,2" });
});
