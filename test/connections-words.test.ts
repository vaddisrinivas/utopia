// @vitest-environment jsdom
// Settings, Connections: the account lines and the form buttons read in the person's language (src/shell/sys/connections.ts).
import { expect, it, vi } from "vitest";

for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech", "expo-crypto"]) vi.doMock(m, () => ({}));
vi.doMock("expo", () => ({ requireOptionalNativeModule: () => null }));
vi.doMock("expo-router", () => ({ router: { push: vi.fn(), replace: vi.fn(), back: vi.fn(), canDismiss: () => false } }));

it("says an account's line in French", async () => {
  localStorage.setItem("utopia:lang", "fr");
  const { SYSTEM } = await import("../src/shell/sys");
  const { setServer } = await import("@utopia/runtime/connectors");
  setServer("mcp-mine", { id: "mcp-mine", name: "Mine", base: "https://mine.test/mcp", auth: { type: "bearer" }, mcp: true, ops: {} } as never);
  await SYSTEM.connections!.warm?.();
  const rows = (SYSTEM.connections!.state!({}) as unknown as { list: { sub: string }[] }).list;
  expect(rows.length).toBeGreaterThan(0);
  for (const r of rows) expect(r.sub).not.toMatch(/Not connected|Connected|Used by|\btools\b/);
});
