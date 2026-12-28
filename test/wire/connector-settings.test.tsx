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

it("the Webhook preset saves a plain address for Workflows only; it connects without asking it for tools", async () => {
  const { act: wait, cleanup, fireEvent, render, screen } = await import("@testing-library/react");
  const { SysApp } = await import("../../src/shell/sys");
  const { appsFor, myServers, setServer, webhookHost, workflowTargets } = await import("@utopia/runtime/connectors");
  const net = vi.spyOn(globalThis, "fetch"), settle = () => wait(() => new Promise((r) => setTimeout(r, 30)));
  const tap = async (name: string | RegExp) => (fireEvent.click(screen.getByRole("button", { name })), settle());
  render(<SysApp id="connections" />);
  await settle();
  await tap(/Add MCP server/);
  await tap("Webhook");
  await tap("Add server");
  expect(myServers()).toEqual([]); // the <…> part of the address isn't filled in
  fireEvent.change(screen.getByLabelText("MCP server address"), { target: { value: "https://n8n.example.com/webhook" } });
  await tap("Add server");
  expect(myServers()[0]).toMatchObject({ id: "mcp-webhook", base: "https://n8n.example.com/webhook", ops: { send: { method: "POST" } } });
  expect(myServers()[0].transport).toBeUndefined();
  expect(workflowTargets(() => [])).toEqual([]); // saved isn't connected
  await tap("Webhook connection");
  await tap("Connect Webhook");
  expect(appsFor("mcp-webhook")).toEqual(["workflows"]);
  expect(webhookHost("mcp-webhook")).toBe("n8n.example.com");
  expect(workflowTargets(() => []).map((t) => t.value)).toEqual(["connector:mcp-webhook/send"]);
  expect(net.mock.calls.filter(([u]) => String(u).includes("n8n.example.com"))).toEqual([]);
  expect(screen.getByRole("button", { name: "Copy token" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Reload tools" })).toBeNull();
  await tap("Copy token");
  expect(screen.queryByText(/Token copied/)).toBeNull(); // no relay, so no address and no token yet
  setServer("mcp-webhook", null);
  cleanup();
});
