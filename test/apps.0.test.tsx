// @vitest-environment jsdom
// Shard 0 of 6 of the app admission gate; the body is test/apps-run.tsx (a file split lets vitest run the shards in parallel workers).
process.env.APPS_SHARD = "0/6";
await import("./apps-run");
