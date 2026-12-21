// Shard 2 of 6 of the golden gate; the body is test/golden-run.ts (a file split lets vitest run the shards in parallel workers).
process.env.GOLDEN_SHARD = "2/6";
await import("./golden-run");
