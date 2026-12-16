import { Platform } from "react-native";
import { accounts, allowApp, appsFor, baseOk, callConnector, cred, mcpOAuth, mcpOps, mcpTools, myRelay, myServers, relayFor, relayOn, serverId, setCred, setRelayOn, setServer, type Connector, type Cred, type Use } from "../../../packages/runtime/connectors";
import { installConnector } from "../../../packages/connectors/plugin";
import { library } from "../../../packages/device/device";
import { forgetGoogle, googleAccess, googleClientId } from "../../../packages/sync/drive";
import { redirectUri, signIn } from "../../../packages/runtime/oauth";
import { command } from "../commands";
import app from "../../../apps/system/connections.utopia.json";
import { ops, provide, system } from "../capabilities";
import type { Args } from "./kit";

import { w } from "../strings/localize";
import { fail } from "./kit";
type Account = Use & { by: string[] };
let list: Account[] | null = null, open = ""; // every account there is to connect (null: loading); the one opened
let adding = false, editing = "", preset = ""; // the MCP server form: adding one, or editing yours with this key; the preset tapped
const web = Platform.OS === "web", s = (v: unknown) => String(v ?? "").trim(), one = (x: unknown) => (x ? [x] : []);
const named = (id: string) => (id === "assistant" ? w("Assistant") : library.get(id)?.name ?? id);
const mine = (key: string) => myServers().some((x) => x.id === key);
/** Who may use an account: the apps that list it, Workflows once installed, and the Assistant for a server of yours. */
const users = (u: Account) => [...new Set([...u.by, ...(library.get("workflows") ? ["workflows"] : []), ...(mine(u.key) ? ["assistant"] : [])])];
const find = (key: unknown) => {
  const u = list?.find((x) => x.key === key);
  if (!u) throw new Error(w("No account {p1}", { p1: String(key) }));
  return u;
};
const load = () => accounts(Object.fromEntries(library.all().map((p) => [p.utopia.id, p.utopia.connectors]))).then((l) => void (list = l));
const close = () => void ((adding = false), (editing = ""), (preset = ""));

// One-tap starts for "Add MCP server": an address to fill in and where to find it. No keys here: you paste yours when you connect.
type Preset = { name: string; base: string; auth: "none" | "bearer" | "header"; headers?: string; direct?: true; help: string };
const PRESETS: Preset[] = [
  { name: "Composio", base: "https://backend.composio.dev/v3/mcp/<server-id>?user_id=<you>", auth: "none", help: "Composio › MCP: make a server with the apps you want, then copy its address here. The address is your key: keep it private." },
  { name: "Pipedream", base: "https://mcp.pipedream.com/<your-server>", auth: "none", help: "mcp.pipedream.com: pick an app, connect your account there, then copy its server address here. If it asks you to sign in, Connect opens that." },
  { name: "Nango", base: "https://api.nango.dev/mcp", auth: "bearer", headers: "connection-id: <connection id>\nprovider-config-key: <integration id>", help: "Your Nango secret key is the token. Fill in the connection and integration ids from Nango › Connections." },
  { name: "MCP on my tailnet", base: "https://<machine>.<tailnet>.ts.net/mcp", auth: "bearer", direct: true, help: "Run “tailscale serve” on the machine with your MCP server for an https *.ts.net address. Only your devices on the tailnet reach it. On the web the server must allow this site (CORS), or turn on “Send through my relay” if your relay is on the tailnet too." },
];
/** The form's fields, as the app holds them at /srv. */
const fields = (d?: Partial<Connector> & { header?: string }) => ({ name: d?.name ?? "", base: d?.base ?? "", auth: d?.auth?.type ?? "none", header: d?.auth?.name ?? "", headers: Object.entries(d?.headers ?? {}).map(([k, v]) => `${k}: ${v}`).join("\n") });

/** Add or edit an MCP server of yours: name, address, how it takes your key. Saved as a setting that travels; the key is entered on Connect. */
async function save(x: Args) {
  const def = editing ? find(editing).def : undefined, p = PRESETS.find((q) => q.name === preset);
  const name = s(x.name), b = s(x.base), auth = s(x.auth) as "none", header = s(x.header);
  if (!name) return w("✗ Give it a name");
  if (/[<>]/.test(b)) return w("✗ Fill in the <…> parts of the address");
  if (!baseOk(b.split("?")[0])) return w("✗ That isn't an https:// address");
  if (s(auth) === "header" && !header) return w("✗ Name the header that takes your key");
  const h = Object.fromEntries(s(x.headers).split("\n").map((l) => l.split(/:(.*)/s).map((v) => v.trim())).filter(([k, v]) => k && v && !/[<>]/.test(v)));
  const id = def?.id ?? serverId(name); // most servers refuse browsers: on the web, calls go through your relay once it's on
  setServer(id, { id, name, transport: "mcp", base: b, auth: { type: auth, ...(s(auth) === "header" && { name: header }), ...(def?.base === b && def.auth.type === auth && def.auth.oauth && { oauth: def.auth.oauth }) }, ...(Object.keys(h).length && { headers: h }), ...(!(p ? p.direct : def && def.browser !== false) && { browser: false }), ops: def?.base === b ? def.ops : {} });
  close();
  await load();
  return w("{name} saved: connect it below", { name });
}
/** Your server's tools, read now and kept as its ops. */
async function reload(u: Account, cr: Cred) {
  const ops = mcpOps(await mcpTools(u.def, cr, undefined, relayFor(u.def)));
  if (!Object.keys(ops).length) throw new Error(w("{name} offers no tools", { name: u.def.name }));
  setServer(u.key, { ...u.def, ops });
  return Object.keys(ops).length;
}

/** One account as the screen shows it; a part that shows or not is a list of 0 or 1. */
const row = (u: Account) => {
  const a = u.def.auth, o = a.oauth, on = !!cred(u.key), allowed = appsFor(u.key), shut = u.key !== open, g = a.type === "google", gOk = web && !!googleClientId();
  const own = mine(u.key), edit = own && editing === u.key, tools = Object.keys(u.def.ops).length;
  const f = { key: u.key, name: u.def.name, label: a.label ?? w("token") }, go = { ...f, text: g ? w("Sign in with Google") : w("Connect {name}", { name: u.def.name }), ok: !g || gOk };
  return {
    ...f,
    icon: on ? "link" : "link-off",
    more: shut ? "expand-more" : "expand-less",
    sub: (on ? `Connected${allowed.length ? ` · ${allowed.map(named).join(", ")}` : ""}` : u.by.length ? `Used by ${u.by.map(named).join(", ")}` : "Not connected") + (own && tools ? ` · ${tools} tools` : ""),
    body: one(!shut && {
      edit: one(edit && { save: "Save" }),
      apps: edit || !on ? [] : users(u).map((id) => ({ ...f, id, app: named(id), yes: allowed.includes(id) })),
      none: one(!edit && on && !users(u).length && f),
      off: one(!edit && on && f),
      yours: one(!edit && own && { ...f, reload: one(on && f) }),
      form: one(!edit && !on && {
        browser: one(u.def.browser === false && web && { ...f, relay: !!relayFor(u.def) }),
        base: one(u.def.base === "ask" && { ...f, hook: u.def.id === "webhook" }),
        user: one(a.type === "basic" && f),
        ask: one(o?.clientId === "ask" && { ...f, uri: redirectUri() }),
        oauth: one(o && f),
        paste: one(o && a.type !== "oauth" && f),
        token: one(!["none", "google", "oauth"].includes(a.type) && { ...f, hint: a.label ?? w("Token") }),
        google: one(g && !gOk && f),
        connect: one(!o && a.type !== "oauth" && go),
        also: one(o && a.type !== "oauth" && go),
        help: one(a.help && { ...f, url: a.help }),
      }),
    }),
  };
};

/** Settings › Connections: your MCP servers and the connectors apps bring (connectors.ts), kept on this device; apps and Workflows use them only once you say so. */
provide("connections", "Every account apps can connect (your MCP servers and the connectors apps bring), with its open form, and the Add server form's presets", () => {
  const relay = myRelay(), via = relayOn() && !!relay;
  const sub = relay ? (via ? `On · ${relay}` : w("For servers that refuse browsers. Only with a relay you run.")) : w("Set up a sync relay first (Settings → Storage)");
  return {
    web: one(web && { relay, sub, on: via }), loading: one(!list && {}), list: (list ?? []).map(row),
    adding: one(adding && { save: "Add server" }), notAdding: one(!adding && {}),
    presets: adding ? PRESETS.map(({ name }) => ({ name, on: name === preset })) : [],
    help: PRESETS.filter((p) => adding && p.name === preset).map(({ help }) => ({ help })),
  };
}, { warm: load, reset: () => (close(), void (open = "")) });
ops("connections", {
  open: ["Open or close one account's details", "key:string", (a) => (close(), void (open = open === a.key ? "" : s(a.key)))],
  add: ["Start the Add MCP server form; returns its empty fields", "", () => (close(), (adding = true), fields()), "object"],
  install: ["Add a connector from a signed package (pasted JSON: its manifest and files); \"✗ …\" if it is refused", "text:string", async (a) => {
    try {
      const { manifest, files } = JSON.parse(s(a.text)) as { manifest: unknown; files: Record<string, string> };
      const why = installConnector(manifest, files ?? {});
      if (why) return `✗ ${why}`;
      await load();
      return w("Connector added");
    } catch (e) {
      return fail(e);
    }
  }, "string"],
  edit: ["Edit one of your MCP servers; returns its fields", "key:string", (a) => (close(), (editing = s(a.key)), fields(find(a.key).def)), "object"],
  cancel: ["Close the server form", "", close],
  preset: ["Fill the form from a preset (Composio, Pipedream, Nango, a tailnet server)", "name:string", (a) => {
    const p = PRESETS.find((q) => q.name === a.name)!;
    preset = p.name;
    return fields({ name: p.name, base: p.base, auth: { type: p.auth }, headers: Object.fromEntries((p.headers ?? "").split("\n").filter(Boolean).map((l) => l.split(": "))) });
  }, "object"],
  save: ["Save an MCP server of yours: name, address, how it takes your key", "name:string base:string auth?:string header?:string headers?:string", save, "string"],
  reload: ["Read your server's tools again", "key:string", async (a) => {
    const u = find(a.key);
    try {
      const n = await reload(u, cred(u.key)!);
      await load();
      return w("{name}: {n} tools", { name: u.def.name, n });
    } catch (e) {
      return fail(e);
    }
  }, "string"],
  remove: ["Remove one of your MCP servers", "key:string", async (a) => {
    const u = find(a.key), r = await command("remove_mcp_server", { id: u.key });
    await load();
    return r.ok ? w("{name} removed", { name: u.def.name }) : `✗ ${r.text}`;
  }, "string"],
  allow: ["Let an app (or Workflows, or the Assistant) use a connected account, or stop it", "key:string app:string yes?:boolean", async (a) => void (await command("server_for_app", { server: s(a.key), app: s(a.app), on: !a.yes }))],
  relay: ["Send calls through your own relay, or stop", "", () => setRelayOn(!relayOn())],
  off: ["Disconnect an account and forget its key", "key:string", (a) => {
    const u = find(a.key);
    setCred(u.key, null);
    if (u.def.auth.type === "google") forgetGoogle(u.def.auth.scopes!);
    return w("{name} disconnected", { name: u.def.name });
  }, "string"],
  connect: ["Connect with a token, a key, a web address, Google's sign-in or the service's own OAuth sign-in; \"✗ …\" if it fails", "key:string token?:string user?:string base?:string appId?:string oauth?:boolean", async (x) => {
    const u = find(x.key), a = u.def.auth, o = a.oauth, ask = o?.clientId === "ask";
    const viaOAuth = !!x.oauth, token = s(x.token), user = s(x.user), base = s(x.base), appId = s(x.appId);
    try {
      if (u.def.base === "ask" && !baseOk(base)) throw new Error(w("That isn't an https:// address"));
      const at = u.def.base === "ask" && { base: base.replace(/\/+$/, "") };
      if (viaOAuth && ask && !appId) throw new Error(w("Enter your {name} app's client id", { name: u.def.name }));
      const next = viaOAuth ? { ...(await signIn(u.def, ask ? appId : o!.clientId)), ...at } : a.type === "google" ? { user: googleClientId() } : { ...(token && { token }), ...(user && { user }), ...at };
      if (viaOAuth) {
        // signed in: the tokens are in next
      } else if (a.type === "google") await googleAccess(next.user!, a.scopes!, u.def.name, true);
      else if (a.type !== "none" && !token) throw new Error(w("Paste your {label}", { label: a.label ?? w("token") }));
      // a connector with a "me" op checks the account before it is kept: a wrong token is never stored
      if (u.def.ops.me && a.type !== "google") await callConnector(u.def, "me", {}, next, undefined, relayFor(u.def));
      // your MCP server: its tools become ops; one that answers 401 with sign-in details gets a Sign in button (a tap, so no pop-up is blocked)
      if (mine(u.key)) try { await reload(u, next); } catch (e) {
        const r = e as { status?: number; www?: string };
        if (r.status !== 401 || o || viaOAuth) throw e;
        setServer(u.key, { ...u.def, auth: { ...a, oauth: await mcpOAuth(u.def.base, r.www, redirectUri()) } });
        await load();
        return w("{name} wants you to sign in: tap “Sign in with {name2}”", { name: u.def.name, name2: u.def.name });
      }
      setCred(u.key, next);
      users(u).forEach((id) => allowApp(u.key, id)); // the apps that list it asked at install; you can switch each off
      await load();
      return w("{name} connected", { name: u.def.name });
    } catch (e) {
      return fail(e);
    }
  }, "string"],
});
export const connections = system("connections", app, () => ({ more: relayOn() && !!myRelay() })); // More starts open while calls go through your relay
