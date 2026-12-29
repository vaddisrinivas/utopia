// Settings › Notion (ADR 0073): bring Notion pages and databases in as Utopia apps, and send apps out as Notion JSON or as new Notion pages.
// Three ways in: a pasted link (read through the official API, which needs a token for anything not public-API readable), an integration token,
// or Sign in with Notion (your own OAuth client, pasted in this screen: none is baked in). The token and client live with the other connector secrets, never in an app.
import { hasLocked } from "@utopia/runtime/shut";
import { isWeb } from "@utopia/util/platform";
import { toast } from "@utopia/core/ui";
import { tell } from "@utopia/util/changes";
import { library } from "@utopia/device/device";
import { cred, setCred } from "@utopia/runtime/connectors";
import { redirectUri } from "@utopia/runtime/oauth";
import { unlockFirst } from "@utopia/device/ownLock";
import type { Created, Found, NotionApi } from "@utopia/blocks/notionApi";
import { sendFile } from "@utopia/sync/files";
import { ops, provide, system } from "../capabilities";
import { said, w } from "../strings/localize";
import { UserError } from "@utopia/util/say";
import { lazyApp } from "./kit";
const app = lazyApp("notion");

const lost = () => { throw new UserError("Can't connect. Check your internet connection and try again. Nothing was lost."); }, notionApi = () => import("@utopia/blocks/notionApi").catch(lost), bridge = () => import("@utopia/import/notionBridge").catch(lost); // loaded at the first button here: no other screen needs them (ADR 0063)
const KEY = "notion", CLIENT = "notion.client"; // connector accounts: the token, and your OAuth client (id in `user`, secret in `token`)
const web = isWeb();
const s = (v: unknown) => String(v ?? "").trim(), one = <T,>(x: T | false | "" | undefined | null) => (x ? [x] : []);
let st: { err?: string; info?: string; found?: Found[]; picked: Set<string>; app?: string; links: Created[]; busy?: boolean } = { picked: new Set(), links: [] };
const token = () => cred(KEY)?.token ?? "";
const api = async (t = token()): Promise<NotionApi> => new (await notionApi()).NotionApi(t);
const fail = (e: unknown) => { st.err = said(e, false) || w("Notion didn't answer"); st.busy = false; };
const pkg = () => library.all().find((a) => a.utopia.id === st.app);
/** Notion's API sends no browser (CORS) headers: everything here works in the phone and desktop apps. */
const needApp = () => (web ? w("Notion's API can't be reached from a browser. Use the phone or desktop app for this.") : "");

async function refresh() { st.found = await (await notionApi()).searchNotion(await api()); }
async function use(t: string) {
  const r = await api(t);
  await r.req("GET", "/users/me"); // a wrong token is never kept
  setCred(KEY, { token: t });
  await refresh();
}

provide("notion", "Notion import and export: connection, the pages found, the app to send out, the new pages made", () => ({
  err: one(st.err && { text: st.err }), info: one(st.info && { text: st.info }),
  web: one(web && { text: needApp() }),
  native: one(!web), // the forms and the localhost redirect only show where Notion's API can be reached
  connected: one(token() && { text: cred(KEY)?.oauth ? w("Signed in with Notion") : w("Connected with your integration token") }),
  notConnected: one(!token()),
  found: (st.found ?? []).slice(0, 50).map((f) => ({ id: f.id, name: `${st.picked.has(f.id) ? "✓ " : ""}${f.kind === "database" ? "▦" : "▤"} ${f.title}` })),
  hasFound: one(st.found?.length),
  noneFound: one(st.found && !st.found.length && { text: w("Notion shows nothing yet: open a page in Notion, ••• › Connections, and add your integration.") }),
  links: st.links.map((c) => ({ text: `${c.title}: ${c.url ?? ""}` })),
  app: st.app ?? "",
  appName: one(pkg() && { text: w("Selected: {name}", { name: pkg()!.name }) }),
  client: one(cred(CLIENT)?.user && { text: w("Your Notion client: {id}…", { id: cred(CLIENT)!.user!.slice(0, 8) }) }),
  redirect: redirectUri(),
  busy: one(st.busy),
}), { reset: () => void (st = { picked: new Set(), links: [], found: st.found }) });

const run = async (f: () => Promise<void>) => { if (st.busy) return; st.err = ""; st.info = ""; st.busy = true; try { await f(); } catch (e) { fail(e); } st.busy = false; };

const bringIn = async (from: { id: string; kind?: Found["kind"] }[]) => (await bridge()).install(await (await notionApi()).importFromNotion(await api(), from), tell);

ops("notion", {
  link: ["Import a pasted Notion link; says plainly when the official API can't read it without a token", "text:string", (a) => run(async () => {
    const { parseNotionLink, PUBLIC_LINK_NOTE } = await notionApi(), l = parseNotionLink(s(a.text));
    if (!l) throw new UserError("That doesn't look like a Notion link");
    if (!token()) throw new UserError("Public Notion pages can't be fetched without signing in. {note}", { note: w(PUBLIC_LINK_NOTE) });
    const n = await bringIn([{ id: l.id }]);
    toast(w("Imported {n} from Notion", { n }));
  })],
  token: ["Connect with an integration token (kept with your other connector secrets) and list what it can see", "token:string", (a) => run(async () => {
    const t = s(a.token);
    if (!t) throw new UserError("Paste an integration token from notion.so/my-integrations");
    await use(t);
    st.info = w("Connected. Pick pages or databases to import.");
  })],
  client: ["Save your own Notion OAuth client (optional): its id and secret stay on this device", "id:string secret:string", (a) => {
    const id = s(a.id), secret = s(a.secret);
    if (!id) return void setCred(CLIENT, null);
    setCred(CLIENT, { user: id, ...(secret && { token: secret }) });
    toast(w("Notion client saved"));
  }],
  signIn: ["Sign in with Notion using your own OAuth client (PKCE and the redirect like Drive); no client id or secret ships with Utopia", "", () => run(async () => {
    const c = cred(CLIENT);
    if (!c?.user) throw new UserError("Paste your own Notion client id first: notion.so/my-integrations, a public integration");
    const token = await (await bridge()).oauthToken(c, w);
    setCred(KEY, { oauth: true, user: c.user, token });
    await refresh();
    st.info = w("Signed in. Pick pages or databases to import.");
  })],
  forget: ["Forget the Notion token", "", () => void (setCred(KEY, null), (st = { picked: new Set(), links: [] }))],
  pick: ["Tick or untick a page or database", "id:string", (a) => void (st.picked.has(s(a.id)) ? st.picked.delete(s(a.id)) : st.picked.add(s(a.id)))],
  importPicked: ["Import the ticked pages and databases as Utopia apps", "", () => run(async () => {
    const t = (st.found ?? []).filter((f) => st.picked.has(f.id));
    if (!t.length) throw new UserError("Tick at least one page or database");
    const n = await bringIn(t.map((f) => ({ id: f.id, kind: f.kind })));
    st.picked.clear();
    toast(w("Imported {n} from Notion", { n }));
  })],
  app: ["Choose the app to send out", "id:string", (a) => void (st.app = s(a.id))],
  json: ["Export Notion JSON: the selected app as a Notion API JSON file, where it maps", "", () => run(async () => {
    const p = pkg();
    if (!p) throw new UserError("Choose an app first");
    const { outJson } = await bridge(), x = await unlockFirst(p.utopia.id, () => outJson(p));
    if (!x.databases.length && !x.pages.length) throw new UserError("This app has no lists that map to Notion");
    await sendFile(`${p.utopia.id}.notion.json`, JSON.stringify(x, null, 2), "application/json", p.name);
    if (hasLocked(p.utopia.id, library.data(p.utopia.id))) toast(w("Not in this file: {what}.", { what: w("locked entries") }));
  })],
  toNotion: ["Export to Notion: make new pages for the selected app under the ticked page; never changes an existing page", "", () => run(async () => {
    const p = pkg(), parent = [...st.picked].reverse().flatMap((id) => st.found?.find((f) => f.id === id && f.kind === "page") ?? [])[0]; // the one ticked last
    if (!p) throw new UserError("Choose an app first");
    if (!parent) throw new UserError("Tick the page the new pages go under");
    const { sendOut } = await bridge(), to = await api(), r = await unlockFirst(p.utopia.id, () => sendOut(to, p, parent, w));
    st.links = r.links;
    st.info = r.info;
  })],
});
export const notion = system("notion", app);
