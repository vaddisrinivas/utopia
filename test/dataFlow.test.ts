// @no-shell
import { readFileSync, existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DATA_FLOWS } from "@utopia/net/dataFlow";

describe("what leaves the device (H083)", () => {
  it("every row names code that exists and still makes a network call", () => {
    for (const f of DATA_FLOWS) {
      expect(existsSync(f.code), f.id).toBe(true);
      expect(readFileSync(f.code, "utf8"), f.id).toMatch(/fetch\(|writing\(fetch, |WebSocket|Linking\.openURL/);
    }
  });
  it("ids are unique and every row says what leaves, where to and how to stop it", () => {
    expect(new Set(DATA_FLOWS.map((f) => f.id)).size).toBe(DATA_FLOWS.length);
    for (const f of DATA_FLOWS) for (const k of ["feature", "leaves", "to", "off"] as const) expect(f[k].length, `${f.id}.${k}`).toBeGreaterThan(3);
  });
  it("the privacy page lists every feature of the table", () => {
    const page = readFileSync("docs/guide/privacy.md", "utf8");
    for (const f of DATA_FLOWS) expect(page, f.feature).toContain(`| ${f.feature} |`);
  });
  it("publishing says it is a list's rows, readable by anyone with the link, in the table and on the page", () => {
    const f = DATA_FLOWS.find((x) => x.id === "publish")!;
    expect(f.leaves).toMatch(/rows of a list.*not encrypted.*anyone with the link/);
    expect(readFileSync("docs/guide/privacy.md", "utf8")).toContain(`| ${f.feature} | ${f.leaves} | ${f.to} | ${f.off} |`);
  });
  it("no other module in packages/{runtime,sync,device,ai,blocks} that sends requests is missing from the table", () => {
    const known = new Set(DATA_FLOWS.map((f) => f.code.split("/").pop()));
    const skip = new Set(["package.ts", "prompt.ts", "skills.gen.ts", "richtext.ts", "calendar.ts", "clouds.ts", "bridge.ts", "googleNative.ts", "bundled.web.ts", "browser.ts", "files.ts", "osModes.ts", "connectors.ts", "mirrors.ts", "text3d.ts", "watch.ts", "discover.ts", "notionBridge.ts"]); // discover.ts: the catalog (the "sources" row); notionBridge.ts: Notion sign-in // watch.ts: only hands an app's request to the watch (https, 200 KB cap); it sends nothing itself (ADR 0074). text3d.ts: its calls are the connector row, and the one direct fetch downloads the model from the provider (no key, nothing sent); connectors.ts runs the connector row\'s calls; mirrors.ts only picks the origin of tool packs and the catalog
    const { readdirSync } = require("node:fs") as typeof import("node:fs");
    const extra = ["runtime", "sync", "device", "ai", "blocks"].flatMap((d) => readdirSync(`packages/${d}`).filter((n) => n.endsWith(".ts") && !known.has(n) && !skip.has(n) && /\bfetch\(|\bwriting\(fetch, /.test(readFileSync(`packages/${d}/${n}`, "utf8"))));
    expect(extra).toEqual([]);
  });
});
