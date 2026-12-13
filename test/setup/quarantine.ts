// Runs before every test file (vitest.config.mts setupFiles): a file listed in test/quarantine.json gets its retries and timeout, nothing else changes.
// Two guards keep a quarantine honest: every retry of a file reuses ONE property-test seed (a fresh seed per retry would let a real fuzz failure pass on a lucky
// retry), and an entry past its `until` day is no longer honoured: its file fails loudly until the flake is fixed or the entry is renewed on purpose.
import { readFileSync } from "node:fs";
import fc from "fast-check";
import { expect, vi } from "vitest";

const { files } = JSON.parse(readFileSync(process.env.UTOPIA_QUARANTINE ?? `${import.meta.dirname}/../quarantine.json`, "utf8")) as { files: { file: string; retry: number; timeout?: number; until?: string }[] };
const path = expect.getState().testPath ?? "";
const q = files.find((f) => path.endsWith(`/${f.file}`));
if (q) {
  if (q.until && !(Date.now() < Date.parse(q.until))) throw new Error(`the quarantine of ${q.file} expired on ${q.until}: fix the flake, or renew the entry in test/quarantine.json with a new reason`);
  const seed = Number(process.env.FC_SEED) || (Date.now() ^ (Math.random() * 2 ** 31)) | 0; // chosen once per file run, so every retry replays the same inputs
  fc.configureGlobal({ seed });
  vi.setConfig({ retry: q.retry, ...(q.timeout && { testTimeout: q.timeout }) } as Parameters<typeof vi.setConfig>[0]); // retry works at runtime; the type lists only the timeouts
}
