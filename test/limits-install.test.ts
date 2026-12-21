import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { fromAny } from "@utopia/device/device";
import { LIMITS } from "@utopia/runtime/package";

const pkg = JSON.parse(readFileSync("apps/habits.utopia.json", "utf8"));
const MAX = LIMITS.fileKB * 1024;
// `{"notes":"…"}` is 12 bytes of JSON around the text.
const withData = (bytes: number) => JSON.stringify({ pkg, data: { notes: "x".repeat(bytes - 12) } });

describe("an app and its data come in up to the file limit, by any road", () => {
  it.each([["1 MB", 2 ** 20], ["4 MB", MAX]])("%s of data installs", async (_, n) => {
    expect((await fromAny(withData(n))).data?.notes).toHaveLength(n - 12);
  });
  it("one byte over refuses, naming the size, the limit and what to do", async () => {
    await expect(fromAny(withData(MAX + 1))).rejects.toThrow(/too big to open: 4\.0 MB; the limit is 4 MB\. Split the app/);
  });
  it("an address that serves a file over the limit refuses instead of cutting it off", async () => {
    const big = withData(MAX + 1);
    const real = globalThis.fetch;
    globalThis.fetch = (async () => new Response(big)) as never;
    try { await expect(fromAny("https://example.test/a.utopia.json")).rejects.toThrow(/the limit is 4 MB/); } finally { globalThis.fetch = real; }
  });
});
