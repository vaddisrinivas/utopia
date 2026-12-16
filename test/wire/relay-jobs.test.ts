// W1 (ADR 0065, ADR 0069): a self-hosted relay with RELAY_JOBS runs a signed webhook job with every device off, once per post; without it the route is not there.
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { signHook } from "../../packages/runner/guard";

const dir = mkdtempSync(join(tmpdir(), "relay-jobs-"));
process.env.RELAY_DIR = dir;
process.env.RELAY_SECRET_HOOK = "s3cr3t-value-123";
// @ts-expect-error tsx-only script path
const { relay } = await import("../../scripts/relay.mts");
let base = "";
beforeAll(async () => {
  await new Promise<void>((r) => relay.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(relay.address() as { port: number }).port}`;
});
afterAll(() => new Promise<void>((r) => relay.close(() => r())));

it("a job is only reachable when the owner opts in, then fires once per signed post and never for a bad signature", async () => {
  expect((await fetch(`${base}/job/ping`, { method: "POST", body: "{}" })).status).toBe(404);
  const file = join(dir, "jobs.json");
  writeFileSync(file, JSON.stringify([{ id: "ping", app: "notes", server: true, trigger: { kind: "webhook", secret: "HOOK" }, code: "function main(e){ return 'pong'; }" }]));
  process.env.RELAY_JOBS = file;
  const body = JSON.stringify(signHook("s3cr3t-value-123", { id: "a1" }));
  const post = async (b: string) => (await (await fetch(`${base}/job/ping`, { method: "POST", body: b })).json()) as { ping: { fired: boolean; text?: string; why?: string } };
  expect((await post(body)).ping).toMatchObject({ fired: true });
  expect((await post(body)).ping).toMatchObject({ fired: false });
  expect((await post(JSON.stringify(signHook("wrong", { id: "a2" })))).ping.fired).toBe(false);
  delete process.env.RELAY_JOBS;
});
