// An app opens and deletes only its own files: those it was handed (picked, recorded, made by a tool), those named after it and those its data names.
// Everything else on the phone is out of reach, first of all the library's own database in the documents folder.
import { File, Paths } from "expo-file-system";
import { raw } from "@utopia/device/device";
import { doc } from "@utopia/device/mediaStore";
import { fileOf, filesIn } from "@utopia/sync/folder";
import { library } from "@utopia/util/libraryPort";
import { isIOS, isWeb } from "@utopia/util/platform";
import { UserError } from "@utopia/util/say";
import { ls } from "@utopia/util/store";

/** Ops whose arguments are words or rows, never opened as a file. `tool` asks for each file as it reads it, `dropFile` before it deletes. */
const WORDS = new Set(["tool", "dropFile", "publish", "connector", "clipboard", "share", "speak"]);
const LOCAL = /^\s*(?:file|content|media):|^\s*\/(?:private\/)?(?:var\/mobile|data\/(?:user|data|media)|storage\/(?:emulated|self)|proc|sdcard|mnt)\//i;
/** Whether it names a file of this device: a path is read as the device reads it, so no other way to write it ("//", "/./", "/../", "%2F") makes it something else. */
const local = (uri: string) => {
  if (LOCAL.test(uri) || !/^\s*[\\/]/.test(uri)) return LOCAL.test(uri);
  let p = uri;
  try { p = decodeURIComponent(uri); } catch { /* read as it stands */ }
  p = p.replace(/\\/g, "/").replace(/\/(?:\.?\/)+/g, "/");
  return LOCAL.test(p) || /\/\.\.(?:\/|$)/.test(p);
};
const handed = new Map<string, Set<string>>();
/** Notes that Utopia gave this file to the app; returns it. */
export const hand = (app: string, uri: string) => (handed.set(app, (handed.get(app) ?? new Set()).add(uri)), uri);
/** A name that stays in the folder it is written to. */
export const plainName = (n: string) => n.replace(/[\\/%]/g, "-");

/** The name of a file kept for the app, where it isn't named by its bytes. */
export const nameFor = (app: string, rest: string) => `file-${/^[a-z0-9-]+$/.test(app) ? app : "utopia"}-${Date.now()}.${plainName(rest)}`;

/** What follows folder `dir` in `uri` ("a.pdf", "Print/a.pdf"); "" for anything outside it or that climbs out. */
const under = (dir: string, uri: string) => {
  try {
    const [d, u] = [dir.replace(/\/?$/, "/"), uri].map(decodeURIComponent);
    return u.startsWith(d) && !/[?#]/.test(uri) && !/\\|(?:^|\/)\.\.?(?:\/|$)/.test(u.slice(d.length)) ? u.slice(d.length) : "";
  } catch { return ""; } // error-ok: not a readable address, so not in the folder
};
const inDocs = (uri: string) => under(doc("x").uri.slice(0, -1), uri);
/** An iPhone moves Utopia's folder with an update: a file kept there under its name (a recording too big to sync) is found where the folder is now. */
export const sinceMoved = (v: unknown): unknown => {
  if (typeof v === "string") return isIOS() ? v.replace(/^file:.*\/Containers\/Data\/Application\/[^/]+\/Documents\/(file-[a-z0-9-]+-\d+\.[^/?#]*)$/, (_, n: string) => doc(n).uri) : v;
  if (Array.isArray(v)) return v.map(sinceMoved);
  return v && Object.getPrototypeOf(v) === Object.prototype ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, sinceMoved(x)])) : v;
};
const named = (name: string, app: string, rest: RegExp) => name.startsWith(app) && rest.test(name.slice(app.length));
const BIG = /^\d+\.[^/]*$/; // after "file-<app>-"
/** A shared-in file, a large file or tool output from before names carried the app, or another app's. */
const LOOSE = /^(?:file-(?:[a-z0-9-]+-)?\d+\.|[0-9a-z]{8}-)[^/]*$/;

export async function owns(app: string, uri: string): Promise<boolean> {
  if (!app || app === "utopia" || !local(uri) || handed.get(app)?.has(uri)) return true; // "" and "utopia": the shell itself
  const n = fileOf(uri);
  if (n ? named(n, `f-${app}-`, /^[0-9a-f]{16}\./) : isWeb() || /^media:/.test(uri)) return true; // a page can't open a file by its address; an old web sound goes by a random id
  const at = n ? "" : inDocs(uri), folder = ls()?.getItem("utopia:folder");
  if (named(at, `file-${app}-`, BIG)) return true;
  if (n || LOOSE.test(at) || /^(?:[^/]+\.wav|Print\/[\w-]+\.pdf)$/.test(under(new File(Paths.cache, "x").uri.slice(0, -1), uri))) {
    const seen = [library.data(app), (await import("@utopia/sync/channel")).open(app).linked()]; // its own data, and what other apps share with it
    return n ? filesIn(seen).has(n) : JSON.stringify(seen).includes(uri);
  }
  const mine = folder && library.mayUse(app)?.utopia.permissions?.includes("files") ? under(folder, uri).split("/").pop()! : ""; // your Utopia folder: what the `folder` op lists
  return !!mine && !/^\.|\.json$|^u-[0-9a-f]{32}\.bin$/.test(mine);
}
/** Whether `app` may delete this file of the documents folder: it is no other app's. */
export function mayDrop(app: string, uri: string): boolean {
  const at = inDocs(uri), others = library.ids().filter((id) => id !== app).map(raw);
  return named(at, `file-${app}-`, BIG) || (LOOSE.test(at) && ![...handed].some(([id, l]) => id !== app && l.has(uri)) && !others.some((d) => d?.$sealed || JSON.stringify(d ?? null).includes(uri.split("/").pop()!)));
}
export const mustOwn = async (app: string, uri: string) => { if (!(await owns(app, uri))) throw new UserError("That file isn't this app's. Choose it again"); };
/** Refuses an op whose arguments name a file that isn't the app's. */
export async function ownArgs(app: string, kind: string, v: unknown): Promise<void> {
  if (WORDS.has(kind)) return;
  if (typeof v === "string") await mustOwn(app, v);
  else if (v && typeof v === "object") for (const x of Object.values(v)) await ownArgs(app, kind, x);
}
