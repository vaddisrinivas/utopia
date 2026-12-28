// Notion bridge logic (ADR 0073, moved out of the shell by ADR 0079): installing what was read, the OAuth exchange and sending an app out.
// The Settings › Notion handler (src/shell/sys/notion.ts) keeps only the screen state and the ops; text and toasts come in as `w`.
import { real } from "@utopia/runtime/demoData";
import { b64, utf8 } from "@utopia/util/bytes";
import { UserError } from "@utopia/util/say";
import { mayOpen } from "@utopia/net/rules";
import { library } from "@utopia/util/libraryPort";
import { hasLocked, showData } from "@utopia/runtime/shut";
import { initialData, parsePackage } from "@utopia/runtime/package";
import { redirectUri } from "@utopia/runtime/oauth";
import { notionToApps } from "@utopia/blocks/convert";
import { notesToNotion, notionToNotes } from "@utopia/blocks/noteNotion";
import { appsToNotionJson, exportToNotion, importFromNotion, type Created, type ExportState, type Found, type NotionApi } from "@utopia/blocks/notionApi";

type W = (s: string, vars?: Record<string, string | number | undefined>) => string;
type Pkg = { utopia: { id: string }; name: string };

const pagesIn = (a: { messages?: unknown[] }) => (a.messages ?? []).map((m) => (m as { createSurface?: { surfaceId?: string } }).createSurface?.surfaceId ?? "").filter((s) => s.startsWith("page_"));
/** Every page import comes as "notion-pages": one that shares no page with the app already there gets the next free id, so it doesn't go over it. */
const beside = <T extends { utopia: { id: string }; messages?: unknown[] }>(a: T): T => {
  if (a.utopia.id !== "notion-pages") return a;
  for (let n = 1, id = a.utopia.id; ; id = `${a.utopia.id}-${++n}`) {
    const had = library.get(id);
    if (!had || pagesIn(had).some((s) => pagesIn(a).includes(s))) return { ...a, utopia: { ...a.utopia, id } };
  }
};

/** Apps from what was read: each Notion database or page set becomes an installed Utopia app (Notes takes them as pages, ADR 0073 §8). */
export const install = (x: Awaited<ReturnType<typeof importFromNotion>>, tell: () => void) => {
  const notes = library.get("notes");
  if (notes) {
    let n = 0;
    const out = library.change("notes", (now) => {
      const pages = (now.pages ?? []) as unknown as { id: string }[], made = notionToNotes(x, new Set(pages.map((r) => r.id)));
      n = made.length;
      return { pages: [...made, ...pages] as never };
    }, () => initialData(notes));
    if (!out.ok) throw new Error(out.text);
    tell();
    return n;
  }
  const apps = notionToApps(x);
  for (const a of apps) library.install(parsePackage(beside(a)), "Before a Notion import");
  tell();
  return apps.length;
};

/** Notes sends its pages out as Notion pages and databases. */
type Notes = { pages?: never[]; checks?: never[]; images?: { page?: string }[] };
const notesOut = (p: Pkg, d = showData("notes", "sent", library.data("notes") as Notes | undefined)) => (p.utopia.id === "notes" ? notesToNotion(d?.pages ?? [], d?.checks) : null);
/** The selected app as Notion API JSON, where it maps. */
export const outJson = (p: Pkg) => { if (!mayOpen(p.utopia.id)) throw new UserError("{name} is closed on this device", { name: p.name }); return notesOut(p) ?? appsToNotionJson([p as never], () => showData(p.utopia.id, "sent", real(p as never, library.data(p.utopia.id))) ?? {}); };

/** Sign in with Notion using your own OAuth client (PKCE and the redirect like Drive); returns the access token. */
export async function oauthToken(c: { user?: string; token?: string }, w: W): Promise<string> {
  const { AuthRequest } = await import("expo-auth-session");
  const to = redirectUri(), discovery = { authorizationEndpoint: "https://api.notion.com/v1/oauth/authorize", tokenEndpoint: "https://api.notion.com/v1/oauth/token" };
  const req = new AuthRequest({ clientId: c.user!, redirectUri: to, extraParams: { owner: "user" } });
  const r = await req.promptAsync(discovery);
  if (r.type !== "success") throw new UserError("Notion sign-in was cancelled");
  const basic = b64(utf8(`${c.user}:${c.token ?? ""}`));
  const res = await fetch(discovery.tokenEndpoint, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Basic ${basic}` }, body: JSON.stringify({ grant_type: "authorization_code", code: r.params.code, redirect_uri: to }) });
  const j = (await res.json()) as { access_token?: string; error_description?: string };
  if (!j.access_token) throw new UserError(j.error_description ? "Notion sign-in failed: {why}" : "Notion sign-in failed", { why: j.error_description });
  return j.access_token;
}

/** Export to Notion: new pages for the app under `parent`, resumable; returns the links made and the note to show. */
export async function sendOut(api: NotionApi, p: Pkg, parent: Found, w: W): Promise<{ links: Created[]; info: string }> {
  const x = outJson(p), key = `utopia:notionExport:${p.utopia.id}`, saved = JSON.parse(globalThis.localStorage?.getItem(key) ?? "null") as (ExportState & { parent?: string }) | null;
  const r = await exportToNotion(api, x, { parent: parent.id, title: p.name, ...(saved && (saved.parent ?? parent.id) === parent.id ? { state: saved } : {}), onState: (state) => void globalThis.localStorage?.setItem(key, JSON.stringify({ ...state, parent: parent.id })) }); // progress counts only under the page it was made under
  globalThis.localStorage?.removeItem(key);
  const out = new Set(x.pages.map((n) => n.id)), left = [...(hasLocked(p.utopia.id, library.data(p.utopia.id)) ? [w("locked entries")] : []), ...(p.utopia.id === "notes" && (library.data("notes") as Notes | undefined)?.images?.some((i) => out.has(i.page ?? "")) ? ["pictures and files attached to notes"] : []), ...r.skipped];
  // a retry doesn't make the root again, so it comes back without its name and address
  const root: Created = { id: r.root.id, kind: "page", title: p.name, url: r.root.url ?? `https://www.notion.so/${r.root.id.replace(/-/g, "")}` };
  return { links: [root, ...r.created.filter((c) => c.id !== r.root.id)].slice(0, 20), info: left.length ? w("Done. Left out: {things}", { things: left.slice(0, 3).join("; ") }) : w("Done: new pages made in Notion") };
}
