import Constants from "expo-constants";
import { useEffect, useState } from "react";
import { Linking, Platform, Switch } from "react-native";
import { glyph } from "../../renderer/kit";
import { theme } from "../../renderer/theme";
import { Btn, Field, Muted, Row, Section } from "../../renderer/ui";
import { accounts, allowApp, appsFor, baseOk, callConnector, cred, myRelay, relayFor, relayOn, setCred, setRelayOn, type Use } from "../../utopia/connectors";
import { library } from "../../utopia/device";
import { forgetGoogle, googleAccess } from "../../utopia/drive";
import { redirectUri, signIn } from "../../utopia/oauth";
import type { SectionProps } from ".";
import { BRAND } from "../../brand";

type Account = Use & { by: string[] };
const { color: c } = theme;
const googleClientId = (): string => (Constants.expoConfig?.extra?.googleClientId as Record<string, string> | undefined)?.[Platform.OS] ?? "";

/** One account: connect it (a token, a key, a web address, Google's sign-in or the service's own OAuth sign-in), then choose which apps (and Workflows) may use it. */
function AccountRow({ u, say, redraw }: { u: Account; say: (m: string) => void; redraw: () => void }) {
  const [open, setOpen] = useState(false), [token, setToken] = useState(""), [user, setUser] = useState(""), [base, setBase] = useState(""), [appId, setAppId] = useState("");
  const a = u.def.auth, o = a.oauth, baked = BRAND.connectors[u.def.id] ?? "", ask = o?.clientId === "ask" && !baked, on = !!cred(u.key), web = Platform.OS === "web";
  const users = [...new Set([...u.by, ...(library.get("workflows") ? ["workflows"] : [])])];
  const connect = async (viaOAuth = false) => {
    try {
      if (u.def.base === "ask" && !baseOk(base.trim())) throw new Error("That isn't an https:// address");
      const at = u.def.base === "ask" && { base: base.trim().replace(/\/+$/, "") };
      if (viaOAuth && ask && !appId.trim()) throw new Error(`Enter your ${u.def.name} app's client id`);
      const next = viaOAuth ? { ...(await signIn(u.def, ask ? appId.trim() : baked || o!.clientId)), ...at } : a.type === "google" ? { user: googleClientId() } : { ...(token.trim() && { token: token.trim() }), ...(user.trim() && { user: user.trim() }), ...at };
      if (viaOAuth) {
        // signed in: the tokens are in next
      } else if (a.type === "google") await googleAccess(next.user!, a.scopes!, u.def.name, true);
      else if (a.type !== "none" && !token.trim()) throw new Error(`Paste your ${a.label ?? "token"}`);
      // a connector with a "me" op checks the account before it is kept: a wrong token is never stored
      if (u.def.ops.me && a.type !== "google") await callConnector(u.def, "me", {}, next, undefined, relayFor(u.def));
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
  const sub = on ? `Connected${appsFor(u.key).length ? ` · ${appsFor(u.key).map((x) => library.get(x)?.name ?? x).join(", ")}` : ""}` : u.by.length ? `Used by ${u.by.map((x) => library.get(x)?.name ?? x).join(", ")}` : "Not connected";
  return (
    <>
      <Row left={glyph(on ? "link" : "link-off", 22, on ? c.accent : c.muted)} title={u.def.name} sub={sub} onPress={() => setOpen(!open)} expanded={open} accessibilityLabel={`${u.def.name} connection`} />
      {!open ? null : on ? (
        <>
          {users.map((app) => {
            const yes = appsFor(u.key).includes(app), name = library.get(app)?.name ?? app;
            return <Row key={app} left={glyph(yes ? "check-box" : "check-box-outline-blank", 22, yes ? c.accent : c.muted)} title={name} sub={yes ? `${name} can use your ${u.def.name}` : "Off"} onPress={() => (allowApp(u.key, app, !yes), redraw())} accessibilityLabel={`${name} may use ${u.def.name}`} />;
          })}
          {!users.length ? <Muted>No app uses it yet. Install Workflows or an app that lists {u.def.name}.</Muted> : null}
          <Row><Btn icon="link-off" label={`Disconnect ${u.def.name}`} kind="ghost" onPress={() => (setCred(u.key, null), a.type === "google" && forgetGoogle(a.scopes!), say(`${u.def.name} disconnected`), redraw())} /></Row>
        </>
      ) : (
        <>
          {u.def.browser === false && web ? <Muted>{relayFor(u.def) ? `${u.def.name} doesn’t answer browsers: its calls go through your relay.` : `${u.def.name} doesn’t answer browsers: connect it in Utopia on your phone, or turn on “Send through my relay” above.`}</Muted> : null}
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
          {a.type === "google" && !(web && googleClientId()) ? <Muted>Google accounts connect on the web for now, with a Google client id in app.json (see the README).</Muted> : null}
          <Row>
            {a.type === "oauth" ? null : <Btn icon="link" label={a.type === "google" ? "Sign in with Google" : `Connect ${u.def.name}`} kind={o ? "ghost" : "primary"} disabled={a.type === "google" && !(web && googleClientId())} onPress={() => void connect()} />}
            {a.help ? <Btn icon="open-in-new" a11y={`Where to get a ${u.def.name} ${a.label ?? "token"}`} kind="ghost" onPress={() => void Linking.openURL(a.help!)} /> : null}
          </Row>
        </>
      )}
    </>
  );
}

/** Settings → Connections: your accounts on outside services (connectors.ts), kept on this device; apps and Workflows use them only once you say so. */
export function Connections({ say }: SectionProps) {
  const [list, setList] = useState<Account[] | null>(null), [n, bump] = useState(0);
  useEffect(() => void accounts(Object.fromEntries(library.all().map((p) => [p.utopia.id, p.utopia.connectors]))).then(setList), [n]);
  const relay = myRelay(), via = relayOn() && !!relay;
  return (
    <Section title="Connections">
      <Muted>Your accounts on other services, for apps that ask and for Workflows. They stay on this device; an app never sees the token, and only reaches the service you connected.</Muted>
      {Platform.OS === "web" ? (
        <>
          <Row title="Send through my relay" sub={relay ? (via ? `On · ${relay}` : "Off") : "Set up a sync relay first (Settings → Storage)"}
            right={<Switch value={via} disabled={!relay} onValueChange={(v) => (setRelayOn(v), bump((x) => x + 1))} accessibilityLabel="Send through my relay" trackColor={{ true: c.accent, false: c.border }} thumbColor={c.white} />} />
          <Muted>For services that refuse browsers (Notion, Drime). Your relay passes each call on to that service only and keeps nothing, but it sees the call in transit: your token, what you send and what comes back. Use it only with a relay you run.</Muted>
        </>
      ) : null}
      {list ? list.map((u) => <AccountRow key={u.key} u={u} say={say} redraw={() => bump((x) => x + 1)} />) : <Muted>Loading…</Muted>}
    </Section>
  );
}
