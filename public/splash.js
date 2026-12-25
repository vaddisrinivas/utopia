// Splash hand-off (docs/guide/brand-assets.md): `loaded` when every script has run (the bundle is in), `done` once React has put the first screen in #root. The splash never takes taps (pointer-events:none) and fades in two phases (art out under an opaque night, then the night out; --splash-out-art/--splash-out-bg in scripts/splash.html) and is removed after both; a dialog enters only after it is gone. The first load of a browser session also waits for the drawing (2.4 s after navigation start; later loads and reduced motion do not), so the wait never exceeds 2.5 s unless the app itself is slower.
// zod probes `new Function` once, which the page's CSP refuses and reports (ADR 0048): say so before the bundle runs.
globalThis.__zod_globalConfig = { jitless: true };
(function () {
  var s = document.getElementById("splash"), r = document.getElementById("root");
  if (!s || !r) return;
  var first = false;
  try { first = !sessionStorage.getItem("utopia-splash"); sessionStorage.setItem("utopia-splash", "1"); } catch (e) {}
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) first = false;
  var b = document.body, ms = function (n) { return parseFloat(getComputedStyle(s).getPropertyValue(n)) || 0; };
  b.classList.add("sp");
  var end = function () {
    s.classList.add("done");
    setTimeout(function () { s.remove(); b.classList.remove("sp"); b.classList.add("sp-in"); setTimeout(function () { b.classList.remove("sp-in"); }, 450); }, ms("--splash-out-art") + ms("--splash-out-bg") + 50);
  };
  var ready = function () { requestAnimationFrame(function () { requestAnimationFrame(function () { var w = first ? 2400 - performance.now() : 0; if (w > 0) setTimeout(end, w); else end(); }); }); };
  if (document.readyState === "complete") s.classList.add("loaded"); else addEventListener("load", function () { s.classList.add("loaded"); });
  if (r.firstChild) ready(); else new MutationObserver(function (_, o) { o.disconnect(); ready(); }).observe(r, { childList: true });
})();
