"use dom";
// The sealed frame (docs/decisions/0026-sealed-web-games.md). On the web this is an ordinary component; on phones and the Mac's WebView it is an Expo DOM component, like the tool host
// (packages/tools/host.dom.tsx). Either way the game is an <iframe sandbox="allow-scripts"> and its messages reach `call` (the bridge) only from that frame.
// Delivery: a phone's WebView has no content policy of its own, so the page is a blob. The web app's policy (scripts only from this site) would be inherited by a blob, and block
// the game, so on the web the frame is `shell`, an empty page of this site (public/game-frame.html) that asks for the game's page by postMessage until it has it (a one-shot send at load left it blank when load came early, twice or again), and holds it in a frame of its own.
// Where the game may go (ADR 0200): nowhere. A frame's moves are its parent's policy: the shell's on the web, and on a phone the one this page gives itself below.
// Play together live (ADR 0032): the connections live here, beside the frame, so a game has no network and input goes straight to it. The host bar (code, QR, who asks, who is in) is this
// page's own, outside the frame: a game can't draw over it or let anyone in.
import type { DOMProps } from "expo/dom";
import QRCode from "qrcode";
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { bridge, fromFrame, type Reply } from "./bridge";
import { liveFor, type LiveUi } from "./liveHost";
import { SANDBOX } from "./sandbox";
import { read } from "@utopia/runtime/session/invite";
import { w } from "../shell/strings/word";

/** The shell's palette, passed in (a DOM component has no theme of its own). */
export type Colors = { bg: string; surface: string; border: string; text: string; muted: string; accent: string; accentText: string; danger: string };
const DARK: Colors = { bg: "#0b0f17", surface: "#141a26", border: "#2a3445", text: "#e8edf5", muted: "#8b97ab", accent: "#7c9cff", accentText: "#0b0f17", danger: "#ff6b81" };
type Props = { doc: string; allow: string; shell?: string; call: (m: unknown) => Promise<unknown>; relay?: string; name?: string; stun?: string; colors?: Colors; dom?: DOMProps };

/** Copies the invite, and says for a moment whether it did. */
function CopyLink({ link, style }: { link: string; style: CSSProperties }) {
  const [said, setSaid] = useState("");
  const copy = async () => {
    setSaid(await navigator.clipboard.writeText(link).then(() => w("Copied"), () => w("Couldn't copy that")));
    setTimeout(() => setSaid(""), 2600);
  };
  return <button style={style} aria-live="polite" onClick={() => void copy()}>{said || w("Copy link")}</button>;
}

export default function Frame({ doc, allow, shell, call, relay = "", name = "", stun = "", colors = DARK }: Props) {
  const ref = useRef<HTMLIFrameElement>(null), old = useRef("");
  const [ui, setUi] = useState<LiveUi | null>(null), [pick, setPick] = useState<{ code: string; show: boolean }>(), [qr, setQr] = useState(""), [join, setJoin] = useState<{ host: string; say(yes: boolean): void }>(), [frame, setFrame] = useState<HTMLIFrameElement | null>(null);
  const blob = useMemo(() => (shell ? "" : URL.createObjectURL(new Blob([doc], { type: "text/html" }))), [doc, shell]);
  const emit = useCallback((live: Record<string, unknown>) => frame?.contentWindow?.postMessage({ utopia: 1, live }, "*"), [frame]);
  const ctl = useMemo(() => liveFor({ relay, name, stun, ui: setUi, emit, ask: (host) => new Promise((ok) => setJoin({ host, say: (yes) => (setJoin(undefined), ok(yes)) })) }), [relay, name, stun, emit]);
  const liveCall = useMemo(() => bridge({ live: ctl.live, join: async (kind, invite) => {
    await ctl.may(read(invite).relay ?? "");
    const r = (await call({ utopia: 1, id: 0, op: "join", kind, invite })) as Reply | null;
    if (r?.error) throw new Error(r.error);
  } }, 30), [ctl, call]);
  useEffect(() => { // a phone: only a blob may load in this page's frame, so a game can't move itself, with its save, to an outside page
    if (!shell) document.head.append(Object.assign(document.createElement("meta"), { httpEquiv: "Content-Security-Policy", content: "frame-src blob:" }));
  }, [shell]);
  useEffect(() => () => ctl.end(), [ctl]); // leaving the game closes its room
  useEffect(() => { // a new page replaces the last one's blob (the last one stays until the frame goes: strict-mode effects must not revoke what is loading)
    if (old.current && old.current !== blob) URL.revokeObjectURL(old.current);
    old.current = blob;
  }, [blob]);
  useEffect(() => {
    const on = (e: MessageEvent) => {
      if (!fromFrame(e, ref.current?.contentWindow)) return;
      if (shell && e.data?.utopiaShell === 1) return void (e.source as Window).postMessage({ utopiaDoc: doc }, "*"); // the shell asks (public/game-frame.html), on every load, until it has the game
      const handle = typeof e.data?.op === "string" && /^(live\.|join$)/.test(e.data.op) ? liveCall : call;
      void handle(e.data).then((r) => r && (e.source as Window).postMessage(r, "*"), () => undefined); // a sandboxed frame has an opaque origin: "*" is the only target, and only that frame is answered
    };
    window.addEventListener("message", on);
    return () => window.removeEventListener("message", on);
  }, [call, liveCall, shell, doc]);
  useEffect(() => { void (ui?.link ? QRCode.toString(ui.link, { type: "svg", margin: 2, errorCorrectionLevel: "L" }) : Promise.resolve("")).then(setQr, () => setQr("")); }, [ui?.link]);
  const joined = ui?.players.length ?? 0, invite = pick && pick.code === ui?.code ? pick.show : joined === 0; // open until someone is in; the bar's button toggles it
  const c = colors, font = "system-ui, sans-serif";
  const btn = (on?: boolean): CSSProperties => ({ font: `600 14px ${font}`, padding: "6px 12px", minHeight: 36, borderRadius: 8, border: `1px solid ${on ? c.accent : c.border}`, background: on ? c.accent : "transparent", color: on ? c.accentText : c.text, cursor: "pointer" });
  return (
    <div style={{ display: "flex", flexDirection: "column", width: "100%", height: "100%", background: "#000", position: "relative" }}>
      {join && (
        <div role="alertdialog" aria-label={w("Play together")} style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8, padding: "6px 10px", background: c.surface, color: c.text, borderBottom: `1px solid ${c.border}`, font: `14px ${font}` }}>
          <span style={{ flex: 1, overflowWrap: "anywhere" }}>{w("Join a game through {relay}?", { relay: join.host || w("public relays") })}</span>
          <button style={btn(true)} onClick={() => join.say(true)}>{w("Join")}</button>
          <button style={btn()} onClick={() => join.say(false)}>{w("No")}</button>
        </div>
      )}
      {ui && (
        <div role="region" aria-label={w("Play together")} style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8, padding: "6px 10px", background: c.surface, color: c.text, borderBottom: `1px solid ${c.border}`, font: `14px ${font}` }}>
          <b>{w("Live")}</b>
          <span>{joined === 1 ? w("1 player") : w("{n} players", { n: joined })}</span>
          <span style={{ color: c.muted, flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{ui.players.map((p) => p.name).join(", ")}</span>
          {ui.note && <span style={{ color: c.danger }} role="alert">{ui.note}</span>}
          {ui.asks.map((a) => (
            <span key={a.id} style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>
              <span>{w("{name} wants to join", { name: a.name })}<span style={{ color: c.muted }}>{` (${a.id.slice(0, 4)})`}</span></span>
              <button style={btn(true)} onClick={() => ctl.approve(a.id)}>{w("Let in")}</button>
              <button style={btn()} onClick={() => ctl.deny(a.id)}>{w("No")}</button>
            </span>
          ))}
          <button style={btn()} aria-expanded={invite} onClick={() => setPick({ code: ui.code, show: !invite })}>{invite ? w("Hide code") : w("Show code")}</button>
          <button style={btn()} onClick={() => ctl.end()}>{w("End")}</button>
        </div>
      )}
      <div style={{ position: "relative", flex: 1, minHeight: 0 }}>
        <iframe ref={(el) => { ref.current = el; setFrame(el); }} title="Game" src={shell || blob} sandbox={SANDBOX} allow={allow} style={{ width: "100%", height: "100%", border: 0, background: "#000", display: "block" }} />
        {ui && invite && (
          <div style={{ position: "absolute", top: 12, right: 12, width: 248, padding: 12, borderRadius: 12, background: c.surface, color: c.text, border: `1px solid ${c.border}`, font: `14px ${font}`, textAlign: "center", boxSizing: "border-box" }}>
            <div role="img" aria-label={w("QR code to join this game")} style={{ width: 200, height: 200, margin: "0 auto", background: "#fff", borderRadius: 8, overflow: "hidden" }} dangerouslySetInnerHTML={{ __html: qr }} />
            <div style={{ font: `700 22px ui-monospace, monospace`, letterSpacing: 1, margin: "8px 0 2px" }} aria-label={w("Code")}>{ui.code}</div>
            <div style={{ color: c.muted }}>{w("Scan with Utopia, or paste the link or code in its box on your phone.")}</div>
            <CopyLink link={ui.link} style={{ ...btn(), marginTop: 8 }} />
          </div>
        )}
      </div>
    </div>
  );
}
