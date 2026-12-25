// The Windows and Linux app's Content-Security-Policy (tauri.conf.json): a written list, each entry with what it is for.
// It stacks with the web build's <meta> policy (scripts/pwa.mjs), so it must allow everything that one allows.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const WHY: Record<string, Record<string, string>> = {
  "default-src": { "'self'": "the app's own files" },
  "script-src": { "'self'": "the built bundle", "'wasm-unsafe-eval'": "WebAssembly (on-device models, image tools); not JavaScript eval", "https://accounts.google.com/gsi/client": "Google sign-in" },
  "object-src": { "'none'": "no plug-ins" },
  "base-uri": { "'self'": "relative addresses can't be repointed" },
  "form-action": { "'self'": "forms post nowhere else" },
  "style-src": { "'self'": "built styles", "'unsafe-inline'": "react-native-web writes styles at run time" },
  "img-src": { "'self'": "own pictures", "https:": "map tiles and pictures apps link to", "data:": "inline pictures", "blob:": "files picked or received" },
  "media-src": { "'self'": "own sounds", "https:": "audio and video apps link to", "data:": "inline clips", "blob:": "recordings" },
  "font-src": { "'self'": "own fonts", "data:": "inline fonts" },
  "frame-src": { "'self'": "editor and runner pages", "https:": "embeds an app declares" },
  "connect-src": {
    "'self'": "own files", "https:": "sync servers, WebDAV, AI and connector hosts the person sets", "wss:": "relays and live play",
    "http://localhost:*": "a model or server on this computer", "http://127.0.0.1:*": "the same, by address", "ws://localhost:*": "its socket",
    "data:": "reading inline files", "blob:": "reading picked files", "ipc:": "Tauri's bridge (macOS, Linux)", "http://ipc.localhost": "Tauri's bridge (Windows)",
  },
  "worker-src": { "'self'": "the service worker and workers", "blob:": "workers built at run time" },
  "manifest-src": { "'self'": "the web manifest", "data:": "an app's own icon manifest" },
};
const parse = (csp: string) => Object.fromEntries(csp.split(";").map((d) => d.trim().split(/\s+/)).map(([k, ...v]) => [k, v]));
const conf = JSON.parse(readFileSync("desktop/tauri/tauri.conf.json", "utf8")).app.security;

describe("desktop CSP", () => {
  it("is exactly the listed entries", () => {
    expect(typeof conf.csp).toBe("string");
    const got = parse(conf.csp);
    expect(Object.fromEntries(Object.entries(got).map(([k, v]) => [k, [...v].sort()]))).toEqual(Object.fromEntries(Object.entries(WHY).map(([k, v]) => [k, Object.keys(v).sort()])));
  });
  it("allows all the web build's policy allows, so nothing that works on the web stops here", () => {
    const web = parse(/const csp = "([^"]+)"/.exec(readFileSync("scripts/pwa.mjs", "utf8"))![1]!), got = parse(conf.csp);
    for (const [k, v] of Object.entries(web)) expect(got[k]).toEqual(expect.arrayContaining(v));
  });
  it("leaves style-src as written: a nonce added there would switch 'unsafe-inline' off", () => {
    expect(conf.dangerousDisableAssetCspModification).toEqual(["style-src"]);
  });
});
