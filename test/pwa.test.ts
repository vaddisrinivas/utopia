import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

let last = "";
const build = (html: string) => {
  const dist = mkdtempSync(join(tmpdir(), "pwa-"));
  mkdirSync(join(dist, "_expo/static/js"), { recursive: true });
  mkdirSync(join(dist, "assets/fonts"), { recursive: true });
  writeFileSync(join(dist, "_expo/static/js/entry-abc.js"), "");
  writeFileSync(join(dist, "assets/fonts/icons-123.ttf"), "");
  writeFileSync(join(dist, "index.html"), html.replace("</html>", "</head></html>"));
  last = dist;
  copyFileSync("public/sw.js", join(dist, "sw.js"));
  execFileSync("node", ["scripts/pwa.mjs", dist]);
  return readFileSync(join(dist, "sw.js"), "utf8");
};

describe("web app offline", () => {
  it("lists every built file for the service worker and versions its cache per release", () => {
    const sw = build("<html>1</html>");
    expect(sw).toContain('const FILES = ["_expo/static/js/entry-abc.js","assets/fonts/icons-123.ttf"];');
    expect(sw).not.toContain('"utopia-dev"');
    const version = sw.match(/"utopia-([0-9a-f]{12})"/)?.[1];
    expect(version).toBeTruthy();
    expect(build("<html>2</html>")).not.toContain(version); // a new release gets a new cache
    expect(readFileSync(join(last, "index.html"), "utf8")).toMatch(/<meta name="utopia-build" content="[0-9a-f]{12}"\/><\/head>/); // and a new sw.js URL
  });
});
