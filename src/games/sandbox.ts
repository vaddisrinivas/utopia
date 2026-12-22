// The sealed frame a web game runs in (docs/decisions/0026-sealed-web-games.md). Pure strings and checks, so the same page is built on the web and in a phone's WebView,
// and so a test can pin the exact attributes and policy.
import { b64 } from "@utopia/util/bytes";
import { hex, type GameEntry } from "@utopia/spec/gameEntry";

/** `sandbox` on the iframe: scripts only. Never the same-origin permission (the game has no storage, cookies or access to this page), never top-navigation, popups, forms or modals. */
export const SANDBOX = "allow-scripts";

/** What a game may be granted, as the entry's `needs` say, and the Permissions-Policy feature each one turns on (`allow` on the iframe). */
export type Needs = { xr?: boolean; motion?: boolean; fullscreen?: boolean };
const FEATURES: [keyof Needs, string[]][] = [["xr", ["xr-spatial-tracking"]], ["motion", ["gyroscope", "accelerometer"]], ["fullscreen", ["fullscreen"]]];
/** The `allow` attribute: only what the entry declares and the person agreed to. Nothing else (no camera, microphone, geolocation, clipboard). */
export const allowOf = (declared: Needs, agreed: Needs) => FEATURES.filter(([k]) => declared[k] && agreed[k]).flatMap(([, f]) => f).join("; ");

/** The Content-Security-Policy: everything is off but what a game needs to draw and run from its own pinned files. Network reaches only the declared hosts (https), and nothing at all when there are none. */
export function csp(hosts: readonly string[]): string {
  const net = hosts.map((h) => `https://${h}`).join(" ");
  const src = (...base: string[]) => [...base, net].filter(Boolean).join(" ");
  return [
    "default-src 'none'",
    "script-src 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval' blob:" + (net ? ` ${net}` : ""), // inline: the page's own scripts are inlined by the loader; a declared host may serve a library
    "style-src 'unsafe-inline' blob:" + (net ? ` ${net}` : ""),
    `img-src ${src("blob:", "data:")}`,
    `media-src ${src("blob:", "data:")}`,
    `font-src ${src("blob:", "data:")}`,
    `connect-src ${net || "'none'"}`, // the loader answers fetch() for pinned files from memory, so this needs no blob: or data:
    "worker-src blob:",
    "frame-src 'none'",
    "form-action 'none'",
    "base-uri 'none'",
  ].join("; ");
}

/** Every file's hash and size checked before anything runs. Throws one plain sentence naming the file. */
export function verifyFiles(entry: Pick<GameEntry, "files">, files: ReadonlyMap<string, Uint8Array>): void {
  for (const f of entry.files) {
    const b = files.get(f.path);
    if (!b) throw new Error(`${f.path} is missing, so this game won't run. Remove it and add it again.`);
    if (b.length !== f.bytes || hex(b) !== f.sha256) throw new Error(`${f.path} isn't what this game was pinned to (its hash doesn't match), so it won't run. Remove it and add it again.`);
  }
  if (files.size !== entry.files.length) throw new Error("This game has files it wasn't pinned with, so it won't run. Remove it and add it again.");
}

const MIME: Record<string, string> = {
  html: "text/html", js: "text/javascript", mjs: "text/javascript", css: "text/css", json: "application/json", wasm: "application/wasm", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif",
  webp: "image/webp", svg: "image/svg+xml", mp3: "audio/mpeg", ogg: "audio/ogg", wav: "audio/wav", glb: "model/gltf-binary", gltf: "model/gltf+json", ttf: "font/ttf", woff: "font/woff", woff2: "font/woff2", txt: "text/plain",
};
const mime = (p: string) => MIME[p.split(".").pop()?.toLowerCase() ?? ""] ?? "application/octet-stream";

/**
 * Inside the frame, before the game: serves the pinned files from memory. It answers fetch() and worker, image, audio and style references to a relative path with the
 * file's own bytes, then rebuilds the entry page with its scripts inlined (so they run in order, before DOMContentLoaded). Nothing is fetched from anywhere: the files are
 * in this page. A game that loads ES modules by relative `import` must be bundled into one file first.
 */
const LOADER = String.raw`(()=>{
const D=JSON.parse(document.getElementById("utopia-files").textContent),M=D.files,E=D.entry,dir=E.slice(0,E.lastIndexOf("/")+1),urls={};
const bytes=p=>Uint8Array.from(atob(M[p][1]),c=>c.charCodeAt(0)),text=p=>new TextDecoder().decode(bytes(p));
const norm=u=>{u=String(u?.href??u);if(/^([a-z][a-z0-9+.-]*:|\/\/|#)/i.test(u))return null;let p=u.split(/[?#]/)[0];p=p[0]==="/"?p.slice(1):dir+p;const o=[];for(const s of p.split("/"))s===".."?o.pop():s&&s!=="."&&o.push(s);try{p=decodeURIComponent(o.join("/"))}catch{p=o.join("/")}return Object.hasOwn(M,p)?p:null};
const url=u=>{const p=norm(u);return p===null?u:(urls[p]??=URL.createObjectURL(new Blob([bytes(p)],{type:M[p][0]})))};
const rf=fetch.bind(window);window.fetch=(r,o)=>{const p=typeof r==="string"||r instanceof URL?norm(r):null;return p===null?rf(r,o):Promise.resolve(new Response(bytes(p),{headers:{"content-type":M[p][0]}}))};
for(const C of [HTMLImageElement,HTMLMediaElement,HTMLSourceElement,HTMLScriptElement]){const d=Object.getOwnPropertyDescriptor(C.prototype,"src");Object.defineProperty(C.prototype,"src",{...d,set(v){d.set.call(this,url(v))}})}
const sa=Element.prototype.setAttribute;Element.prototype.setAttribute=function(n,v){return sa.call(this,n,/^(src|href|poster)$/i.test(n)?url(v):v)};
const W=Worker;window.Worker=class extends W{constructor(u,o){super(url(u),o)}};
const css=t=>t.replace(/url\(\s*(['"]?)([^)'"]+)\1\s*\)/g,(m,q,u)=>"url("+q+url(u)+q+")");
const doc=new DOMParser().parseFromString(text(E),"text/html");
for(const l of [...doc.querySelectorAll('link[rel~="stylesheet"]')]){const p=norm(l.getAttribute("href"));if(p!==null){const s=doc.createElement("style");s.textContent=css(text(p));l.replaceWith(s)}}
for(const s of doc.querySelectorAll("style"))s.textContent=css(s.textContent);
for(const e of doc.querySelectorAll("[src],[href],[poster]"))if(e.localName!=="script")for(const a of ["src","href","poster"])e.hasAttribute(a)&&e.setAttribute(a,e.getAttribute(a));
const live=n=>{if(n.localName!=="script")return n;const s=document.createElement("script");for(const a of n.attributes)a.name!=="src"&&s.setAttribute(a.name,a.value);const p=n.hasAttribute("src")?norm(n.getAttribute("src")):null;if(p!==null)s.textContent=text(p);else if(n.hasAttribute("src")){s.src=n.getAttribute("src");s.async=false}else s.textContent=n.textContent;return s};
for(const a of doc.body.attributes)document.body.setAttribute(a.name,a.value);
document.title=doc.title;
const put=n=>n.localName==="script"?live(n):document.importNode(n,true);
for(const n of [...doc.head.childNodes])document.head.append(put(n));
for(const n of [...doc.body.childNodes])document.body.append(put(n));
})();`;

/** The whole page the iframe loads: the policy first, then the files, then the loader (in the body, so the page it builds has a head and a body to fill). `files` are verified before this is called. */
export function frameDoc(entry: Pick<GameEntry, "entry" | "files" | "hosts">, files: ReadonlyMap<string, Uint8Array>): string {
  const data = JSON.stringify({ entry: entry.entry, files: Object.fromEntries(entry.files.map((f) => [f.path, [mime(f.path), b64(files.get(f.path)!)]])) });
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${csp(entry.hosts).replace(/"/g, "&quot;")}"><meta name="viewport" content="width=device-width,initial-scale=1"><style>html,body{margin:0;height:100%;background:#000}</style><script type="application/json" id="utopia-files">${data.replace(/</g, "\\u003c")}</script></head><body><script>${LOADER}</script></body></html>`;
}
