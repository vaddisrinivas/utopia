import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

let last = "";
const build = (html: string, manifest = "") => {
  const dist = mkdtempSync(join(tmpdir(), "pwa-"));
  mkdirSync(join(dist, "_expo/static/js"), { recursive: true });
  mkdirSync(join(dist, "assets/fonts"), { recursive: true });
  writeFileSync(join(dist, "_expo/static/js/entry-abc.js"), "");
  writeFileSync(join(dist, "assets/fonts/icons-123.ttf"), "");
  mkdirSync(join(dist, "editor")); writeFileSync(join(dist, "editor/index.html"), "<html></html>"); // pwa.mjs refuses a dist without the editor page
  writeFileSync(join(dist, "embed.html"), ""); writeFileSync(join(dist, "embed.js"), ""); // and without the Embed frame
  writeFileSync(join(dist, "index.html"), html);
  if (manifest) writeFileSync(join(dist, "manifest.webmanifest"), manifest);
  last = dist;
  copyFileSync("public/sw.js", join(dist, "sw.js"));
  execFileSync("node", ["scripts/pwa.mjs", dist]);
  return readFileSync(join(dist, "sw.js"), "utf8");
};

describe("web app offline", () => {
  it("lists every built file for the service worker and versions its cache per release", () => {
    const sw = build("<html><head></head>1</html>");
    expect(sw).toContain('const FILES = ["_expo/static/js/entry-abc.js","assets/fonts/icons-123.ttf","editor/index.html","embed.html","embed.js"];');
    expect(sw).not.toContain('"utopia-dev"');
    const version = sw.match(/"utopia-([0-9a-f]{12})"/)?.[1];
    expect(version).toBeTruthy();
    expect(build("<html><head></head>2</html>")).not.toContain(version); // a new release gets a new cache
    expect(readFileSync(join(last, "index.html"), "utf8")).toMatch(/<meta name="utopia-build" content="[0-9a-f]{12}"\/><\/head>/); // and a new sw.js URL
    expect(readFileSync(join(last, "index.html"), "utf8")).toContain(`<meta name="utopia-version" content="${JSON.parse(readFileSync("app.json", "utf8")).expo.version}"/>`); // the Mac app takes no older build
    const csp = readFileSync(join(last, "index.html"), "utf8").match(/<head><meta http-equiv="Content-Security-Policy" content="([^"]+)"/)?.[1] ?? "";
    for (const rule of ["script-src 'self' 'wasm-unsafe-eval' https://accounts.google.com/gsi/client;", "object-src 'none';", "base-uri 'self';", "manifest-src 'self' data:", "frame-src 'self' https:"]) expect(csp).toContain(rule); // the policy the page loads under
    expect(csp).not.toMatch(/'unsafe-eval'/); // wasm only, never eval of strings
  });

  it("paints the SVG splash inline before any script, with no request but splash.js", () => {
    build('<html><head></head><body><div id="root"></div></body></html>');
    const html = readFileSync(join(last, "index.html"), "utf8");
    expect(html).toMatch(/<div id="splash"[^>]*><svg.*<\/svg><\/div><div id="root"><\/div><script src="\/splash\.js"><\/script>/s);
    const mark = html.slice(html.indexOf('id="splash"'), html.indexOf('id="root"'));
    expect(mark).not.toMatch(/<img|src=|srcset=|url\((?!#)/); // pure inline SVG + CSS
    expect(readFileSync("public/splash.js", "utf8")).not.toMatch(/fetch|XMLHttp|import\(/);
    expect(existsSync("public/splash")).toBe(false);
  });

  it("says it is UTF-8 where a browser looks for that, once: the scripts' words are real letters", () => {
    build('<!doctype html>\n<html lang="en">\n  <head>\n    <meta charset="utf-8" />\n    <title>x</title></head><body><div id="root"></div></body></html>');
    const page = readFileSync(join(last, "index.html"));
    expect(page.subarray(0, 1024).toString()).toContain('<meta charset="utf-8"/>');
    expect(page.toString().match(/charset=/gi)).toHaveLength(1);
  });

  it("versions every icon URL so Chrome refetches a new icon", () => {
    build('<html><head><link rel="icon" href="/favicon.ico"/></head><body><div id="root"></div></body></html>', JSON.stringify({ icons: [{ src: "icon-192.png" }] }));
    const html = readFileSync(join(last, "index.html"), "utf8");
    expect(html).toMatch(/<link rel="icon" href="\/favicon\.ico\?v=[0-9a-f]{8}"\/>/);
    expect(html).toMatch(/<link rel="apple-touch-icon" href="\/icon-180\.png\?v=[0-9a-f]{8}"\/>/);
    expect(html.match(/rel="icon"/g)).toHaveLength(1);
    expect(readFileSync(join(last, "manifest.webmanifest"), "utf8")).toMatch(/"src": "icon-192\.png\?v=[0-9a-f]{8}"/);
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
