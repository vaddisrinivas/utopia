import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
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
  writeFileSync(join(dist, "index.html"), html);
  last = dist;
  copyFileSync("public/sw.js", join(dist, "sw.js"));
  execFileSync("node", ["scripts/pwa.mjs", dist]);
  return readFileSync(join(dist, "sw.js"), "utf8");
};

describe("web app offline", () => {
  it("lists every built file for the service worker and versions its cache per release", () => {
    const sw = build("<html><head></head>1</html>");
    expect(sw).toContain('const FILES = ["_expo/static/js/entry-abc.js","assets/fonts/icons-123.ttf"];');
    expect(sw).not.toContain('"utopia-dev"');
    const version = sw.match(/"utopia-([0-9a-f]{12})"/)?.[1];
    expect(version).toBeTruthy();
    expect(build("<html><head></head>2</html>")).not.toContain(version); // a new release gets a new cache
    expect(readFileSync(join(last, "index.html"), "utf8")).toMatch(/<meta name="utopia-build" content="[0-9a-f]{12}"\/><\/head>/); // and a new sw.js URL
    const csp = readFileSync(join(last, "index.html"), "utf8").match(/<head><meta http-equiv="Content-Security-Policy" content="([^"]+)"/)?.[1] ?? "";
    for (const rule of ["script-src 'self' 'wasm-unsafe-eval' https://accounts.google.com/gsi/client;", "object-src 'none';", "base-uri 'self';", "manifest-src 'self' data:", "frame-src 'self' https:"]) expect(csp).toContain(rule); // the policy the page loads under
    expect(csp).not.toMatch(/'unsafe-eval'/); // wasm only, never eval of strings
  });

  it("writes a real page per catalog app and shell route, with the same shell as index.html", () => {
    const sw = build("<html><head><title>Utopia</title></head>x</html>");
    mkdirSync(join(last, "catalog"), { recursive: true });
    writeFileSync(join(last, "catalog/index.json"), JSON.stringify({ apps: [{ name: 'Habits <&> "Co"', description: "Streaks & more", utopia: { id: "habits" } }, { name: "Bad", utopia: { id: "../x" } }] }));
    execFileSync("node", ["scripts/pages.mjs", last]);
    const index = readFileSync(join(last, "index.html"), "utf8");
    const html = readFileSync(join(last, "app/habits.html"), "utf8");
    expect(html).toContain("<title>Habits &lt;&amp;&gt; &quot;Co&quot; · Utopia</title>");
    expect(html).toContain('<meta property="og:title" content="Habits &lt;&amp;&gt; &quot;Co&quot; · Utopia"/>');
    expect(html).toContain('<meta property="og:description" content="Streaks &amp; more"/>');
    expect(html).toContain('<meta name="twitter:card" content="summary"/>');
    expect(html).toContain("/app/habits");
    const meta = (h: string) => [h.match(/<meta http-equiv="Content-Security-Policy"[^>]+>/)?.[0], h.match(/<meta name="utopia-build"[^>]+>/)?.[0]];
    expect(meta(html)).toEqual(meta(index));
    expect(meta(html)[0]).toBeTruthy();
    expect(html.startsWith("<html><head><meta http-equiv=")).toBe(true); // the policy stays first
    expect(readFileSync(join(last, "settings.html"), "utf8")).toContain("<title>Settings · Utopia</title>");
    expect(existsSync(join(last, "app/x.html")) || existsSync(join(last, "x.html"))).toBe(false);
    expect(sw).not.toContain("app/habits"); // the offline list is built files only
  });
});
