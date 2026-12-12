// Runs before every test file (vitest.config.mts setupFiles): a file listed in test/quarantine.json gets its retries and timeout, nothing else changes.
import { readFileSync } from "node:fs";
import { expect, vi } from "vitest";

const { files } = JSON.parse(readFileSync(process.env.UTOPIA_QUARANTINE ?? `${import.meta.dirname}/../quarantine.json`, "utf8")) as { files: { file: string; retry: number; timeout?: number }[] };
const path = expect.getState().testPath ?? "";
const q = files.find((f) => path.endsWith(`/${f.file}`));
if (q) vi.setConfig({ retry: q.retry, ...(q.timeout && { testTimeout: q.timeout }) } as Parameters<typeof vi.setConfig>[0]); // retry works at runtime; the type lists only the timeouts
