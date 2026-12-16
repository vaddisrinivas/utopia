// P1: the web build's shared chunk (__common-*.js: three.js, the AI SDK, vega, d3, ... modules that only async chunks use, 3.2 MB) is not loaded at start-up.
// scripts/pwa.mjs turns its <script> tag into a marker (data-lazy-common); the first dynamic import() loads it, then the chunk asked for. Everything else is Expo's own asyncRequire.
const base = require("expo/internal/async-require-module");
let common;
const lazy = () => (typeof document === "undefined" ? null : document.querySelector("script[data-lazy-common]"));
const ready = () => {
  const tag = lazy();
  if (!tag) return null;
  return (common ??= new Promise((ok, no) => {
    const s = document.createElement("script");
    s.src = tag.getAttribute("src"); s.onload = () => ok(); s.onerror = () => { common = undefined; no(new Error("Could not load " + s.src)); };
    document.head.appendChild(s);
  }));
};
const gate = (go, id, paths) => { const wait = paths && paths[String(id)] != null ? ready() : null; // only a chunk that is still to load needs the shared one
   return wait && !globalThis.__utopiaCommon ? wait.then(() => { globalThis.__utopiaCommon = 1; return go(); }) : go(); };
const asyncRequire = (id, paths, name) => { const r = gate(() => base(id, paths, name), id, paths); const p = Promise.resolve(r); p._result = r; return p; };
asyncRequire.unstable_importMaybeSync = (id, paths) => gate(() => base.unstable_importMaybeSync(id, paths), id, paths);
asyncRequire.prefetch = (id, paths, name) => { void gate(() => base.prefetch(id, paths, name), id, paths); };
asyncRequire.unstable_resolve = base.unstable_resolve;
asyncRequire.unstable_createWorker = base.unstable_createWorker;
module.exports = asyncRequire;
