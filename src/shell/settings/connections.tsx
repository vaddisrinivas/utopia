import { useEffect, useState } from "react";
import { Linking, Platform, Switch } from "react-native";
import { glyph } from "../../renderer/kit";
import { theme } from "../../renderer/theme";
import { Btn, Field, Muted, Row, Section } from "../../renderer/ui";
import { accounts, allowApp, appsFor, baseOk, callConnector, cred, mcpOAuth, mcpOps, mcpTools, myRelay, myServers, relayFor, relayOn, serverId, setCred, setRelayOn, setServer, type Connector, type Cred, type Use } from "../../utopia/connectors";
import { library } from "../../utopia/device";
import { forgetGoogle, googleAccess, googleClientId } from "../../utopia/drive";
import { redirectUri, signIn } from "../../utopia/oauth";
import { More } from "./more";
import type { SectionProps } from ".";

type Account = Use & { by: string[] };
const { color: c } = theme;
const nameOf = (app: string) => (app === "assistant" ? "Assistant" : library.get(app)?.name ?? app);

// One-tap starts for "Add MCP server": an address to fill in and where to find it. No keys here: you paste yours when you connect.
type Preset = { name: string; base: string; auth: "none" | "bearer" | "header"; headers?: string; direct?: true; help: string };
const PRESETS: Preset[] = [
  { name: "Composio", base: "https://backend.composio.dev/v3/mcp/<server-id>?user_id=<you>", auth: "none", help: "Composio › MCP: make a server with the apps you want, then copy its address here. The address is your key: keep it private." },
  { name: "Pipedream", base: "https://mcp.pipedream.com/<your-server>", auth: "none", help: "mcp.pipedream.com: pick an app, connect your account there, then copy its server address here. If it asks you to sign in, Connect opens that." },
  { name: "Nango", base: "https://api.nango.dev/mcp", auth: "bearer", headers: "connection-id: <connection id>\nprovider-config-key: <integration id>", help: "Your Nango secret key is the token. Fill in the connection and integration ids from Nango › Connections." },
  { name: "MCP on my tailnet", base: "https://<machine>.<tailnet>.ts.net/mcp", auth: "bearer", direct: true, help: "Run “tailscale serve” on the machine with your MCP server for an https *.ts.net address. Only your devices on the tailnet reach it. On the web the server must allow this site (CORS), or turn on “Send through my relay” if your relay is on the tailnet too." },
];
const AUTHS = [["none", "None or sign-in"], ["bearer", "Bearer token"], ["header", "Header"]] as const;

/** Add or edit an MCP server of yours: name, address, how it takes your key. Saved as a setting that travels; the key is entered on Connect. */
function ServerForm({ def, say, done }: { def?: Connector; say: (m: string) => void; done: () => void }) {
  const [name, setName] = useState(def?.name ?? ""), [base, setBase] = useState(def?.base ?? ""), [auth, setAuth] = useState(def?.auth.type ?? "none"), [header, setHeader] = useState(def?.auth.name ?? "");
  const [headers, setHeaders] = useState(Object.entries(def?.headers ?? {}).map(([k, v]) => `${k}: ${v}`).join("\n")), [p, setP] = useState<Preset>();
  const save = () => {
    try {
      const b = base.trim();
      if (!name.trim()) throw new Error("Give it a name");
      if (/[<>]/.test(b)) throw new Error("Fill in the <…> parts of the address");
      if (!baseOk(b.split("?")[0])) throw new Error("That isn't an https:// address");
      if (auth === "header" && !header.trim()) throw new Error("Name the header that takes your key");
      const h = Object.fromEntries(headers.split("\n").map((l) => l.split(/:(.*)/s).map((x) => x.trim())).filter(([k, v]) => k && v && !/[<>]/.test(v)));
      const id = def?.id ?? serverId(name); // most servers refuse browsers: on the web, calls go through your relay once it's on
      setServer(id, { id, name: name.trim(), transport: "mcp", base: b, auth: { type: auth as "none", ...(auth === "header" && { name: header.trim() }), ...(def?.base === b && def.auth.type === auth && def.auth.oauth && { oauth: def.auth.oauth }) }, ...(Object.keys(h).length && { headers: h }), ...(!(p ? p.direct : def && def.browser !== false) && { browser: false }), ops: def?.base === b ? def.ops : {} });
      say(`${name.trim()} saved: connect it below`);
      done();
    } catch (e) {
      say(`✗ ${(e as Error).message}`);
    }
  };
  return (
    <>
      {def ? null : <Row>{PRESETS.map((x) => <Btn key={x.name} label={x.name} small kind={p === x ? "primary" : "ghost"} onPress={() => (setP(x), setName(x.name), setBase(x.base), setAuth(x.auth), setHeaders(x.headers ?? ""))} />)}</Row>}
      {p ? <Muted>{p.help}</Muted> : null}
      <Field value={name} onChangeText={setName} placeholder="Name" accessibilityLabel="MCP server name" />
      <Field value={base} onChangeText={setBase} autoCapitalize="none" autoCorrect={false} placeholder="Address, e.g. https://mcp.example.com/mcp" accessibilityLabel="MCP server address" />
      <Row>{AUTHS.map(([k, l]) => <Btn key={k} label={l} small kind={auth === k ? "primary" : "ghost"} onPress={() => setAuth(k)} />)}</Row>
      {auth === "header" ? <Field value={header} onChangeText={setHeader} autoCapitalize="none" autoCorrect={false} placeholder="Header name, e.g. x-api-key" accessibilityLabel="Header that takes your key" /> : null}
      <Field value={headers} onChangeText={setHeaders} autoCapitalize="none" autoCorrect={false} multiline placeholder="More headers (optional), one per line: name: value" accessibilityLabel="More headers" />
      <Row><Btn icon="check" label={def ? "Save" : "Add server"} kind="primary" onPress={save} /><Btn label="Cancel" kind="ghost" onPress={done} /></Row>
    </>
  );
}

/** One account: connect it (a token, a key, a web address, Google's sign-in or the service's own OAuth sign-in), then choose which apps (and Workflows) may use it. */
function AccountRow({ u, say, redraw }: { u: Account; say: (m: string) => void; redraw: () => void }) {
  const [open, setOpen] = useState(false), [token, setToken] = useState(""), [user, setUser] = useState(""), [base, setBase] = useState(""), [appId, setAppId] = useState(""), [edit, setEdit] = useState(false);
  const a = u.def.auth, o = a.oauth, ask = o?.clientId === "ask", on = !!cred(u.key), web = Platform.OS === "web";
  const mine = myServers().some((s) => s.id === u.key), tools = Object.keys(u.def.ops).length;
  const users = [...new Set([...u.by, ...(library.get("workflows") ? ["workflows"] : []), ...(mine ? ["assistant"] : [])])];
  /** Your server's tools, read now and kept as its ops. */
  const reload = async (cr: Cred) => {
    const ops = mcpOps(await mcpTools(u.def, cr, undefined, relayFor(u.def)));
    if (!Object.keys(ops).length) throw new Error(`${u.def.name} offers no tools`);
    setServer(u.key, { ...u.def, ops });
    return Object.keys(ops).length;
  };
  const connect = async (viaOAuth = false) => {
    try {
      if (u.def.base === "ask" && !baseOk(base.trim())) throw new Error("That isn't an https:// address");
      const at = u.def.base === "ask" && { base: base.trim().replace(/\/+$/, "") };
      if (viaOAuth && ask && !appId.trim()) throw new Error(`Enter your ${u.def.name} app's client id`);
      const next = viaOAuth ? { ...(await signIn(u.def, ask ? appId.trim() : o!.clientId)), ...at } : a.type === "google" ? { user: googleClientId() } : { ...(token.trim() && { token: token.trim() }), ...(user.trim() && { user: user.trim() }), ...at };
      if (viaOAuth) {
        // signed in: the tokens are in next
      } else if (a.type === "google") await googleAccess(next.user!, a.scopes!, u.def.name, true);
      else if (a.type !== "none" && !token.trim()) throw new Error(`Paste your ${a.label ?? "token"}`);
      // a connector with a "me" op checks the account before it is kept: a wrong token is never stored
      if (u.def.ops.me && a.type !== "google") await callConnector(u.def, "me", {}, next, undefined, relayFor(u.def));
      // your MCP server: its tools become ops; one that answers 401 with sign-in details gets a Sign in button (a tap, so no pop-up is blocked)
      if (mine) try { await reload(next); } catch (e) {
        const r = e as { status?: number; www?: string };
        if (r.status !== 401 || o || viaOAuth) throw e;
        setServer(u.key, { ...u.def, auth: { ...a, oauth: await mcpOAuth(u.def.base, r.www, redirectUri()) } });
        say(`${u.def.name} wants you to sign in: tap “Sign in with ${u.def.name}”`);
        return redraw();
      }
      setCred(u.key, next);
      users.forEach((app) => allowApp(u.key, app)); // the apps that list it asked at install; you can switch each off below
      setToken("");
      setUser("");
      setBase("");
      say(`${u.def.name} connected`);
    } catch (e) {
      say(`✗ ${(e as Error).message}`);
    }
    redraw();
  };
  const sub = (on ? `Connected${appsFor(u.key).length ? ` · ${appsFor(u.key).map(nameOf).join(", ")}` : ""}` : u.by.length ? `Used by ${u.by.map(nameOf).join(", ")}` : "Not connected") + (mine && tools ? ` · ${tools} tools` : "");
  const yours = mine ? (
    <Row>
      {on ? <Btn icon="refresh" label="Reload tools" kind="ghost" onPress={() => void reload(cred(u.key)!).then((n) => say(`${u.def.name}: ${n} tools`), (e: Error) => say(`✗ ${e.message}`)).then(redraw)} /> : null}
      <Btn icon="edit" label="Edit" kind="ghost" onPress={() => setEdit(true)} />
      <Btn icon="delete" label="Remove" kind="danger" onPress={() => (setServer(u.key, null), say(`${u.def.name} removed`), redraw())} />
    </Row>
  ) : null;
  return (
    <>
      <Row left={glyph(on ? "link" : "link-off", 22, on ? c.accent : c.muted)} title={u.def.name} sub={sub} onPress={() => setOpen(!open)} expanded={open} accessibilityLabel={`${u.def.name} connection`} />
      {!open ? null : edit ? (
        <ServerForm def={u.def} say={say} done={() => (setEdit(false), redraw())} />
      ) : on ? (
        <>
          {users.map((app) => {
            const yes = appsFor(u.key).includes(app), name = nameOf(app);
            return <Row key={app} left={glyph(yes ? "check-box" : "check-box-outline-blank", 22, yes ? c.accent : c.muted)} title={name} sub={yes ? `${name} can use your ${u.def.name}` : "Off"} onPress={() => (allowApp(u.key, app, !yes), redraw())} accessibilityLabel={`${name} may use ${u.def.name}`} />;
          })}
          {!users.length ? <Muted>No app uses it yet. Install Workflows or an app that lists {u.def.name}.</Muted> : null}
          <Row><Btn icon="link-off" label={`Disconnect ${u.def.name}`} kind="ghost" onPress={() => (setCred(u.key, null), a.type === "google" && forgetGoogle(a.scopes!), say(`${u.def.name} disconnected`), redraw())} /></Row>
          {yours}
        </>
      ) : (
        <>
          {u.def.browser === false && web ? <Muted>{relayFor(u.def) ? `${u.def.name} doesn’t answer browsers: its calls go through your relay.` : `${u.def.name} doesn’t answer browsers: connect it in Utopia on your phone, or turn on “Send through my relay” under More.`}</Muted> : null}
          {u.def.base === "ask" ? <Field value={base} onChangeText={setBase} autoCapitalize="none" autoCorrect={false} placeholder={u.def.id === "webhook" ? "Webhook address, e.g. https://n8n.example.com/webhook" : `Your ${u.def.name} address, e.g. https://n8n.example.com`} accessibilityLabel={`${u.def.name} address`} /> : null}
          {a.type === "basic" ? <Field value={user} onChangeText={setUser} autoCapitalize="none" placeholder="User name" accessibilityLabel={`${u.def.name} user name`} /> : null}
          {o ? (
            <>
              {ask ? <Field value={appId} onChangeText={setAppId} autoCapitalize="none" autoCorrect={false} placeholder={`Client id of your ${u.def.name} OAuth app`} accessibilityLabel={`${u.def.name} client id`} /> : null}
              {ask ? <Muted>{`Make an OAuth app in ${u.def.name} with the redirect address ${redirectUri()}, then enter its client id. No secret is needed.`}</Muted> : null}
              <Row><Btn icon="login" label={`Sign in with ${u.def.name}`} kind="primary" onPress={() => void connect(true)} /></Row>
              {a.type !== "oauth" ? <Muted>{`Or paste a ${a.label ?? "token"}:`}</Muted> : null}
            </>
          ) : null}
          {a.type !== "none" && a.type !== "google" && a.type !== "oauth" ? <Field value={token} onChangeText={setToken} secureTextEntry autoCapitalize="none" autoCorrect={false} placeholder={a.label ?? "Token"} accessibilityLabel={`${u.def.name} ${a.label ?? "token"}`} onSubmitEditing={() => void connect()} /> : null}
          {a.type === "google" && !(web && googleClientId()) ? <Muted>Google accounts connect on the web for now, with your Google client (Settings › Storage › Your Google account).</Muted> : null}
          <Row>
            {a.type === "oauth" ? null : <Btn icon="link" label={a.type === "google" ? "Sign in with Google" : `Connect ${u.def.name}`} kind={o ? "ghost" : "primary"} disabled={a.type === "google" && !(web && googleClientId())} onPress={() => void connect()} />}
            {a.help ? <Btn icon="open-in-new" a11y={`Where to get a ${u.def.name} ${a.label ?? "token"}`} kind="ghost" onPress={() => void Linking.openURL(a.help!)} /> : null}
          </Row>
          {yours}
        </>
      )}
    </>
  );
}

/** Settings → Connections: your MCP servers and the connectors apps bring (connectors.ts), kept on this device; apps and Workflows use them only once you say so. */
export function Connections({ say }: SectionProps) {
  const [list, setList] = useState<Account[] | null>(null), [n, bump] = useState(0), [adding, setAdding] = useState(false);
  useEffect(() => void accounts(Object.fromEntries(library.all().map((p) => [p.utopia.id, p.utopia.connectors]))).then(setList), [n]);
  const relay = myRelay(), via = relayOn() && !!relay;
  return (
    <Section title="Connections">
      <Muted>Your accounts, for apps, Workflows and the Assistant. Apps never see your keys.</Muted>
      {adding ? <ServerForm say={say} done={() => (setAdding(false), bump((x) => x + 1))} /> : <Row left={glyph("add", 22, c.accent)} title="Add MCP server" sub="Composio, Pipedream, Nango, one on your tailnet, or any address" onPress={() => setAdding(true)} accessibilityLabel="Add MCP server" />}
      {list ? list.map((u) => <AccountRow key={u.key} u={u} say={say} redraw={() => bump((x) => x + 1)} />) : <Muted>Loading…</Muted>}
      {/* web only: most servers refuse browsers, so their calls can go through your own relay (see the Connectors guide for what it sees) */}
      {Platform.OS === "web" ? (
        <More open={via}>
          <Row title="Send through my relay" sub={relay ? (via ? `On · ${relay}` : "For servers that refuse browsers. Only with a relay you run.") : "Set up a sync relay first (Settings → Storage)"}
            right={<Switch value={via} disabled={!relay} onValueChange={(v) => (setRelayOn(v), bump((x) => x + 1))} accessibilityLabel="Send through my relay" trackColor={{ true: c.accent, false: c.border }} thumbColor={c.white} />} />
        </More>
      ) : null}
    </Section>
  );
}
