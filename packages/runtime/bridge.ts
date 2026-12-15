import { LIMITS } from "./package";
import type { AppRuntime } from "./runtime";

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

/** Pages the shell carries for apps to embed (`Embed {asset: "blocks"}`), loaded only when one is shown: an app file stays small (512 KB) and the page works offline. */
export const ASSETS: Record<string, () => Promise<string>> = { blocks: () => import("../../src/shell/blocks/page.gen").then((m) => m.default) };

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const KB = LIMITS.dataKB * 1024;
/** Handles one message from the page; the reply as a string, or null when it isn't a bridge message at all. */
export async function answer(rt: Bridged | null, raw: unknown): Promise<string | null> {
  let m: unknown = raw;
  try { if (typeof raw === "string") m = raw.length > KB ? null : JSON.parse(raw); } catch { return null; }
  if (!isObj(m) || m.utopia !== 1 || typeof m.id !== "number") return null;
  try {
    if (!rt) throw new Error("this page isn't connected to an app");
    const s = (k: string) => String(m[k]);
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
