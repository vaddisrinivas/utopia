import { lower } from "@utopia/net/build";
import { LIMITS } from "./package";
import type { AppRuntime } from "./runtime";
import { parseJson } from "@utopia/util/json";
import { decimal, UserError } from "@utopia/util/say";
import { hasUnsafeKey, isObj } from "@utopia/util/obj";
import { hash32 } from "@utopia/util/hash";

/**
 * The bridge between an app and a page it carries itself (Embed with `html`): the page reads and writes the app's data and runs its
 * actions and natives, and nothing else. Natives go through the app's own gate (permissions, hosts), so a page can do what the app can.
 * Messages are JSON strings {utopia: 1, id, op, ...}, answered {utopia: 1, id, ok, value | error}.
 */
export type Bridged = Pick<AppRuntime, "read" | "write" | "call" | "native">;

/** The client the page gets: utopia.get(path), set(path, value), run(action, args), native(kind, args), each returning a promise of a JSON value. */
const CLIENT = `(function(){var n=0,p={},w=window.ReactNativeWebView;
function call(o,a){return new Promise(function(r,j){var id=++n;p[id]=[r,j];var m=JSON.stringify(Object.assign({utopia:1,id:id,op:o},a));w?w.postMessage(m):parent.postMessage(m,"*")})}
addEventListener("message",function(e){var d=e.data;try{if(typeof d==="string")d=JSON.parse(d)}catch(x){return}
if(!d||d.utopia!==1||!p[d.id])return;var h=p[d.id];delete p[d.id];d.ok?h[0](d.value):h[1](new Error(d.error))});
window.utopia={get:function(path){return call("get",{path:path})},set:function(path,value){return call("set",{path:path,value:value})},
run:function(name,args){return call("run",{name:name,args:args})},native:function(kind,args){return call("native",{kind:kind,args:args})}}})();`;

/** A page can't reach the network or leave itself: scripts and styles run, data/blob images load, nothing else. */
const CSP = "default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; worker-src blob:; form-action 'none'; base-uri 'none'";
/** The page as the app's own document: lockdown first, then the client, then the app's HTML. */
export const bridgedPage = (html: string) => `<meta http-equiv="Content-Security-Policy" content="${CSP}"><script>${CLIENT}</script>${html}`;
/** The same on a phone: the web view asks about every address (one outside `originWhitelist` would go to the system browser, data and all) and only the page itself opens. */
export const STAYS = { originWhitelist: ["*"], setSupportMultipleWindows: false, // Android: a window the page opens is asked about too, not handed to the system browser
  onShouldStartLoadWithRequest: (r: { url: string }) => r.url.startsWith("about:") };
/** Web (ADR 0107): a `srcdoc` frame inherits the app's page policy, so its inline scripts are blocked in production. The frame is instead the static embed.html (own policy, the client as external embed.js);
 *  the page's html arrives once, over a MessagePort the frame hands its parent, and is inserted so its scripts run. Everything after goes over that port, which dies with the document: a page the frame navigates to is neither heard nor answered. Both files are generated from this module (scripts/embed-build.mts). */
const LOADER = `var d0,up=parent,ch=new MessageChannel(),port=ch.port1;port.onmessage=function(e){var d=e.data;if(!d0&&d&&d.utopiaEmbed===1&&typeof d.html==="string"){d0=1;shut();window.parent={postMessage:function(m){port.postMessage(m)}};document.body.append(document.createRange().createContextualFragment(d.html))}else dispatchEvent(new MessageEvent("message",{data:d}))};up.postMessage({utopiaEmbed:1},"*",[ch.port2]);`;
/** Nothing in a page's own policy stops it from going to another address with what it read, but the policy of the document around it does (`frame-src`). So embed.html first holds itself once more, and passes the port of the inner one on, once. Before the page has anything to tell, both `shut` frames to this site's own addresses too. (WebRTC stays open: no browser has a policy for it that holds, docs/THREAT-MODEL.md.) */
const HOLDER = `var f=document.createElement("iframe"),sent;addEventListener("message",function(e){if(sent||e.source!==f.contentWindow||!e.data||e.data.utopiaEmbed!==1||!e.ports[0])return;sent=1;shut();parent.postMessage(e.data,"*",[e.ports[0]])});f.setAttribute("sandbox","allow-scripts");f.style.cssText="position:fixed;inset:0;border:0;width:100%;height:100%";f.src="embed.html"+location.search+"&page=1";document.body.append(f);`;
const PAGE_CSP = `${CSP.replace("script-src ", "script-src 'self' ")}; frame-src 'self'`, PAGE_JS = `function shut(){var m=document.createElement("meta");m.httpEquiv="Content-Security-Policy";m.content="frame-src 'none'";document.head.append(m)}\nif(/&page=1$/.test(location.search)){\n${CLIENT}\n${LOADER}\n}else{${HOLDER}}\n`;
/** The frame and its script change their address when they change: a browser still holding an old copy can't pair it with a newer Utopia (the frame would stay empty). */
const VERSION = hash32(PAGE_CSP + PAGE_JS).toString(36);
export const EMBED_PAGE = `embed.html?v=${VERSION}`;
export const embedFiles = () => ({
  "embed.html": `<!doctype html><meta http-equiv="Content-Security-Policy" content="${PAGE_CSP}"><body><script src="embed.js?v=${VERSION}"></script>\n`,
  "embed.js": PAGE_JS,
});

/** Pages the shell carries for apps to embed (`Embed {asset: "blocks"}`), loaded only when one is shown: an app file stays small (512 KB) and the page works offline. */
export const ASSETS: Record<string, () => Promise<string>> = { blocks: () => import("@utopia/blocks/workflows/page.gen").then((m) => m.default) };

const MAX_KB = lower("bridgeKB", LIMITS.bridgeKB), KB = MAX_KB * 1024;
/** Handles one message from the page; the reply as a string, or null when it isn't a bridge message at all. */
export async function answer(rt: Bridged | null, raw: unknown): Promise<string | null> {
  let m: unknown = raw;
  if (typeof raw === "string" && raw.length > KB) { // too big to parse: answer the page by its id (read from the start, where the client puts it) so its promise settles
    const id = /^\{"utopia":1,"id":(\d+),/.exec(raw.slice(0, 64))?.[1];
    return id ? JSON.stringify({ utopia: 1, id: Number(id), ok: false, error: new UserError("This is too big to send at once: {mb} MB; the limit is {max} MB. Save photos and recordings as files, or split the data into smaller saves", { mb: decimal(raw.length / 2 ** 20, 1), max: decimal(MAX_KB / 1024) }).message }) : null;
  }
  try { if (typeof raw === "string") m = parseJson(raw); } catch { return null; }
  if (!isObj(m) || m.utopia !== 1 || typeof m.id !== "number") return null;
  try {
    if (!rt) throw new UserError("this page isn't connected to an app");
    const s = (k: string) => String(m[k]);
    if (m.op === "set" && hasUnsafeKey(m.value)) throw new UserError("A name can't be empty or __proto__. Choose another name."); // sync could not carry it; data from your own devices is not refused
    const value = m.op === "get" ? rt.read(s("path"))
      : m.op === "set" ? (rt.write(s("path"), m.value ?? null), null)
      : m.op === "run" ? (await rt.call(s("name"), isObj(m.args) ? m.args : {}), null)
      : m.op === "native" ? (await rt.native(s("kind"), m.args)) ?? null
      : (() => { throw new Error(`unknown request ${String(m.op)}`); })();
    return JSON.stringify({ utopia: 1, id: m.id, ok: true, value });
  } catch (e) {
    return JSON.stringify({ utopia: 1, id: m.id, ok: false, error: (e as Error).message });
  }
}
