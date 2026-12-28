// @no-shell
// Utopia as a server for outside agents (scripts/mcp.mts): what it reads out goes through the one gate (ADR 0188), like the assistant's.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";

type Deps = { read: (app: string) => unknown; allowed: (app: string) => boolean };
const got = vi.hoisted(() => ({ deps: null as unknown }));
vi.mock("@utopia/runner/mcpStdio", () => ({ serveMcp: async (d: unknown) => void (got.deps = d) }));

it("an offered app: without the entries locked one by one, and not at all while it is closed to AI or shut", async () => {
  Object.assign(process.env, { UTOPIA_STORE: join(mkdtempSync(join(tmpdir(), "gate-mcp-")), "store.json"), UTOPIA_MCP_APPS: "till" });
  // @ts-expect-error tsx-only script path
  await import("../scripts/mcp.mts");
  const { library } = await import("@utopia/device/device"), { setShutCheck } = await import("@utopia/runtime/shut"), deps = got.deps as Deps;
  library.install({ name: "Till", description: "", utopia: { v: 1, id: "till", actions: { lock: [{ op: "native", name: "unlock", args: { reason: "Lock it" }, into: "/ui/ok" }] }, lists: { rows: { title: "text" } } }, messages: [{ version: "1.0", createSurface: { surfaceId: "main", catalogId: "https://utopia.dev/catalog/v1", dataModel: { rows: [] }, components: [{ id: "root", component: "Text", text: "x" }] } }] } as never);
  library.grant("till"); library.save("till", { rows: [{ id: "a", title: "takings 912", locked: true }, { id: "b", title: "plain words" }] } as never);
  expect(deps.allowed("till")).toBe(true); expect(JSON.stringify(deps.read("till"))).toContain("plain words"); expect(JSON.stringify(deps.read("till"))).not.toContain("takings 912");
  setShutCheck((id) => id === "till", () => true); expect(deps.allowed("till")).toBe(false); expect(deps.read("till") ?? null).toBeNull();
});
