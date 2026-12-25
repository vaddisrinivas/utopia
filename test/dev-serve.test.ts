// @no-shell
import { afterAll, describe, expect, it } from "vitest";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { localFileIn } from "@utopia/runtime/onebox";
import { openLink, serveApp } from "../scripts/lib/serve-app";

// ADR 0106 E: `npm run dev <file>` serves the file on localhost and prints a link /open?url= accepts.
const dir = mkdtempSync(join(tmpdir(), "dev-serve-"));
const file = join(dir, "a.utopia.json");
writeFileSync(file, JSON.stringify({ name: "A" }));
let stop: (() => void) | undefined;
afterAll(() => stop?.());

describe("serveApp", () => {
  it("serves the file fresh on each request, with CORS, and the link round-trips", async () => {
    const { server, url } = await serveApp(() => JSON.parse(readFileSync(file, "utf8")));
    stop = () => server.close();
    expect(await (await fetch(url)).json()).toEqual({ name: "A" });
    writeFileSync(file, JSON.stringify({ name: "B" }));
    const res = await fetch(url);
    expect(res.headers.get("access-control-allow-origin")).toBe("*");
    expect(await res.json()).toEqual({ name: "B" });
    expect(localFileIn(openLink(url, "http://localhost:8081"))).toBe(url);
  });
});
