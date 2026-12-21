// PIPE1: every source (file text, link, QR, address, Drive address) reads into the same Shared and fails the same way on a bad file.
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { linkFor, readSource, directLink, type Source } from "@utopia/device/device";
import { parsePackage } from "@utopia/runtime/package";

const text = readFileSync("apps/notes.utopia.json", "utf8");
const want = parsePackage(JSON.parse(text)).utopia.id;
const real = globalThis.fetch;
afterEach(() => { globalThis.fetch = real; });
const serve = (body: string) => { globalThis.fetch = (async () => new Response(body, { status: 200 })) as typeof fetch; };

describe("one install pipeline", () => {
  it("file text, link, QR, address and Drive address all read to the same app", async () => {
    serve(text);
    const link = linkFor(parsePackage(JSON.parse(text)));
    const sources: Source[] = [
      { kind: "file", input: text }, { kind: "text", input: text }, { kind: "link", input: link }, { kind: "qr", input: link },
      { kind: "url", input: "https://example.test/notes.utopia.json" }, { kind: "drive", input: "https://drive.google.com/file/d/abc123/view" },
    ];
    for (const s of sources) expect((await readSource(s)).pkg.utopia.id, s.kind).toBe(want);
  });
  it("a Drive share address is rewritten to a direct download before it is read", () => {
    expect(directLink("https://drive.google.com/file/d/abc123/view")).toBe("https://drive.google.com/uc?export=download&id=abc123");
  });
  it("a broken file is refused with the same error from every source", async () => {
    const bad = JSON.stringify({ utopia: 1 });
    serve(bad);
    const msgs = await Promise.all((["file", "text", "url", "drive"] as const).map((kind) => readSource({ kind, input: kind === "url" || kind === "drive" ? "https://example.test/x.utopia.json" : bad }).then(() => "ok", (e: Error) => e.message)));
    expect(new Set(msgs).size).toBe(1);
    expect(msgs[0]).not.toBe("ok");
  });
});
