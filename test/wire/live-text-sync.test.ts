// W1 (ADR 0069): live text edited on one device appears on another after a sync: updates ride the app's own list in the library snapshot.
import { expect, it, vi } from "vitest";
import { parseV1 } from "../support/v1";

vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), Platform: { OS: "web" }, Alert: {}, AppState: {}, Linking: {}, Share: {} }));
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech", "expo-crypto"]) vi.doMock(m, () => ({}));
const mem = (): Storage => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) } as never; };
const pkg = parseV1({ name: "Notes", description: "d", utopia: { v: 1, id: "notes" }, messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: "https://utopia.dev/catalog/v1", dataModel: { liveText: [] }, components: [{ id: "root", component: "Text", text: "x" }] } }] });

it("an edit on device A shows on device B after the snapshot is applied and the sync is told", async () => {
  const { library } = await import("@utopia/device/device");
  const { liveText } = await import("@utopia/sync/text/bind");
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: mem() });
  library.install(pkg);
  const a = await liveText("notes", "ann", "plan");
  a.text.insert(0, "hello");
  await a.text.flush();
  const snap = JSON.parse(JSON.stringify(library.snapshot()));
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: mem() }); // device B
  library.apply(snap);
  const b = await liveText("notes", "bob", "plan");
  expect(b.text.value).toBe("hello");
  b.text.insert(5, " world");
  await b.text.flush();
  expect(library.data("notes")!.liveText).toHaveLength(2);
  a.stop(); b.stop();
});
