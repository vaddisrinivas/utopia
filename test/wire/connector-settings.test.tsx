// @vitest-environment jsdom
// W1 (ADR 0068): Settings › Connections takes a pasted signed connector package and the connector joins the built-ins.
import { expect, it, vi } from "vitest";
import { ed25519 } from "@noble/curves/ed25519.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js";

for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech", "expo-crypto"]) vi.doMock(m, () => ({}));
vi.doMock("expo", () => ({ requireOptionalNativeModule: () => null }));
vi.doMock("expo-router", () => ({ router: { push: vi.fn(), replace: vi.fn(), back: vi.fn(), canDismiss: () => false } }));
const { signManifest } = await import("@utopia/runtime/package");
const { BUILT_INS: CONNECTORS } = await import("@utopia/runtime/builtins");

it("pasting a signed connector package in Connections installs it; a bad one is refused in words", async () => {
  const { act: wait, cleanup, fireEvent, render, screen } = await import("@testing-library/react");
  const { SysApp } = await import("../../src/shell/sys");
  const settle = () => wait(() => new Promise((r) => setTimeout(r, 30)));
  const text = JSON.stringify({ id: "todoist", name: "Todoist", base: "https://api.todoist.com", auth: { type: "bearer" }, ops: { tasks: { path: "/rest/v2/tasks" } } });
  const manifest = signManifest({ id: "acme.todoist", kind: "connector", version: "1.0.0", pluginApi: 1, entry: "connector.json", files: [{ path: "connector.json", sha256: bytesToHex(sha256(utf8ToBytes(text))), size: utf8ToBytes(text).length }] } as never, ed25519.utils.randomSecretKey() as never);
  render(<SysApp id="connections" />);
  await settle();
  const paste = async (v: string) => (fireEvent.change(screen.getByLabelText("Connector package"), { target: { value: v } }), fireEvent.click(screen.getByRole("button", { name: "Add connector package" })), settle());
  await paste("not json");
  expect(CONNECTORS.todoist).toBeUndefined();
  await paste(JSON.stringify({ manifest, files: { "connector.json": text } }));
  expect(CONNECTORS.todoist?.name).toBe("Todoist");
  delete CONNECTORS.todoist;
  cleanup();
});
