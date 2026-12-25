// @no-shell
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";

it("corrupt secrets file is kept, not overwritten", async () => {
  const d = mkdtempSync(join(tmpdir(), "sec-"));
  process.env.UTOPIA_SECRETS = join(d, "secrets.json");
  writeFileSync(process.env.UTOPIA_SECRETS, "{broken", { mode: 0o600 });
  const m = await import("../packages/runner/secrets.node");
  expect(() => m.setSecret("x" as never, "v")).toThrow(/corrupt/);
  const bad = readdirSync(d).filter((f) => f.startsWith("secrets.json.bad-"));
  expect(bad).toHaveLength(1);
  expect(readFileSync(join(d, bad[0]), "utf8")).toBe("{broken");
});
