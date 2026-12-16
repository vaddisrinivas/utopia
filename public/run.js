// Utopia everywhere (ADR 0067): run any .utopia.json in a browser with nothing installed. This page reads the app from a URL (?app=https://…/x.utopia.json) or a file
// you pick, checks that it is JSON, and hands it to the web app's own open route (/open#<app>), which checks it with the same rules as everywhere else, asks for
// what it needs, and runs it with the same runtime. Nothing is uploaded: the app travels in the address fragment, which browsers never send to a server.
(function (root) {
  var MAX = 2000000; // the open route refuses longer links
  /** The open link for an app file's text, relative to this page. Throws a plain sentence when it can't be one. */
  function openLink(text, base) {
    text = String(text).replace(/^﻿/, "").trim();
    var j;
    try { j = JSON.parse(text); } catch (e) { throw new Error("That isn't a JSON app file (.utopia.json)."); }
    if (!j || typeof j !== "object" || Array.isArray(j) || !(j.utopia || j.pkg)) throw new Error("That JSON isn't a Utopia app: it has no \"utopia\" section.");
    var bytes = new TextEncoder().encode(JSON.stringify(j)), s = "";
    for (var i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    var h = btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    if (h.length > MAX) throw new Error("This app is too big to open from a link.");
    return (base || "./") + "open#" + h;
  }
  /** Reads the app at an address (https only, or the same site), then returns its open link. */
  async function fromUrl(url, base, fetcher) {
    var u = new URL(url, root.location ? root.location.href : undefined);
    if (u.protocol !== "https:" && u.hostname !== "localhost" && u.hostname !== "127.0.0.1") throw new Error("Only https addresses can be opened.");
    var r = await (fetcher || root.fetch)(u.href);
    if (!r.ok) throw new Error("That address said " + r.status + ".");
    return openLink((await r.text()).slice(0, 4000000), base);
  }
  async function start(doc, loc, fetcher) {
    var say = function (m) { doc.getElementById("msg").textContent = m; };
    var go = function (p) { return p.then(function (link) { loc.href = link; }, function (e) { say(e.message); }); };
    doc.getElementById("file").addEventListener("change", function (ev) { var f = ev.target.files[0]; if (f) go(f.text().then(function (t) { return openLink(t); })); });
    doc.getElementById("open").addEventListener("click", function () { var v = doc.getElementById("url").value.trim(); if (v) go(fromUrl(v, undefined, fetcher)); });
    var q = new URLSearchParams(loc.search).get("app");
    if (q) { doc.getElementById("url").value = q; await go(fromUrl(q, undefined, fetcher)); }
  }
  var api = { openLink: openLink, fromUrl: fromUrl, start: start };
  if (typeof module === "object" && module.exports) module.exports = api; else root.utopiaRun = api;
  if (root.document && root.document.getElementById("msg")) start(root.document, root.location);
})(typeof globalThis === "object" ? globalThis : this);
