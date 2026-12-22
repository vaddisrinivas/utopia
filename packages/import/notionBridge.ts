// Notion bridge logic (ADR 0073, moved out of the shell by ADR 0079): installing what was read, the OAuth exchange and sending an app out.
// The Settings › Notion handler (src/shell/sys/notion.ts) keeps only the screen state and the ops; text and toasts come in as `w`.
import { b64, utf8 } from "@utopia/util/bytes";
import { UserError } from "@utopia/util/say";
import { library } from "@utopia/util/libraryPort";
import { initialData, parsePackage } from "@utopia/runtime/package";
import { redirectUri } from "@utopia/runtime/oauth";
import { notionToApps } from "@utopia/blocks/convert";
import { notesToNotion, notionToNotes } from "@utopia/blocks/noteNotion";
import { appsToNotionJson, exportToNotion, importFromNotion, type Created, type ExportState, type Found, type NotionApi } from "@utopia/blocks/notionApi";

type W = (s: string, vars?: Record<string, string | number | undefined>) => string;
type Pkg = { utopia: { id: string }; name: string };

/** Apps from what was read: each Notion database or page set becomes an installed Utopia app (Notes takes them as pages, ADR 0073 §8). */
export const install = (x: Awaited<ReturnType<typeof importFromNotion>>, tell: () => void) => {
  const notes = library.get("notes"), saved = notes ? ((library.data("notes") ?? initialData(notes)) as { pages?: { id: string }[] }) : null;
  if (notes && saved) {
    const made = notionToNotes(x, new Set((saved.pages ?? []).map((r) => r.id)));
    library.save("notes", { ...saved, pages: [...made, ...(saved.pages ?? [])] } as never);
    tell();
    return made.length;
  }
  const apps = notionToApps(x);
  for (const a of apps) library.install(parsePackage(a), "Before a Notion import");
  tell();
  return apps.length;
};

/** Notes sends its pages out as Notion pages and databases. */
const notesOut = (p: Pkg) => (p.utopia.id === "notes" ? notesToNotion(((library.data("notes") as { pages?: never[] } | undefined)?.pages ?? []) as never) : null);
/** The selected app as Notion API JSON, where it maps. */
export const outJson = (p: Pkg) => notesOut(p) ?? appsToNotionJson([p as never], () => library.data(p.utopia.id) as Record<string, unknown>);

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
  const x = outJson(p), key = `utopia:notionExport:${p.utopia.id}`, saved = globalThis.localStorage?.getItem(key);
  const r = await exportToNotion(api, x, { parent: parent.id, title: p.name, ...(saved ? { state: JSON.parse(saved) as ExportState } : {}), onState: (state) => void globalThis.localStorage?.setItem(key, JSON.stringify(state)) });
  globalThis.localStorage?.removeItem(key);
  return { links: [r.root, ...r.created.filter((c) => c.id !== r.root.id)].slice(0, 20), info: r.skipped.length ? w("Done. Left out: {things}", { things: r.skipped.slice(0, 3).join("; ") }) : w("Done: new pages made in Notion") };
}
