"use dom";
// A phone as a controller (docs/decisions/0032-play-together-live.md): asks for a name, waits for the host to let it in, then shows what the game asked for (a d-pad, buttons, a tap
// zone, a pick area, tilt and motion, a heart-rate strap) and sends each touch over the data channel, stamped with its clock. A DOM component, so it is the same page in a phone's
// browser, the Mac app and the phone apps' web view. The connection is made here; nothing about it passes through the app.
import type { DOMProps } from "expo/dom";
import { useCallback, useEffect, useRef, useState, type CSSProperties, type PointerEvent as PE, type ReactNode } from "react";
import { w } from "../shell/strings/word";
import { type Guest, type GuestEvent, type Input, type Layout, type Player, type Rtc, httpMail, join } from "@utopia/sync/live";
import type { Colors } from "./Frame.dom";
import { NO_STRAP, connectStrap, strapSupported } from "./hr";

type Props = { code: string; relay: string; name?: string; stun?: string; colors?: Colors; dom?: DOMProps };
const DARK: Colors = { bg: "#0b0f17", surface: "#141a26", border: "#2a3445", text: "#e8edf5", muted: "#8b97ab", accent: "#7c9cff", accentText: "#0b0f17", danger: "#ff6b81" };
type Phase = "ask" | "wait" | "connecting" | "live" | "end";
const font = "system-ui, sans-serif", SEATS = ["#7c9cff", "#ff9f6b", "#5fd4a0", "#f7c948", "#c08bff", "#ff6b81", "#4fc3f7", "#a3e635"];
const round = (n: number | null | undefined, d = 1) => (n == null ? 0 : Math.round(n * 10 ** d) / 10 ** d);

const buttonStyle = (c: Colors, on = false, big = false): CSSProperties => ({ font: `700 ${big ? 22 : 16}px ${font}`, minHeight: big ? "min(72px, 14dvh)" : 48, padding: "8px 16px", borderRadius: 14, border: `2px solid ${on ? c.accent : c.border}`, background: on ? c.accent : c.surface, color: on ? c.accentText : c.text, touchAction: "none", cursor: "pointer" });
/** A click no finger or mouse made (Enter, a screen reader) has `detail` 0 and no pointer events. */
/** A button that is down while the finger is: sends 1 on touch and 0 on release, cancel or leaving. (Outside the page's component, so a redraw never drops a press.) */
function Hold({ id, label, send, c }: { id: string; label: ReactNode; send: (m: Input) => void; c: Colors }) {
  const [down, setDown] = useState(false);
  const set = (d: 0 | 1) => (e: PE) => { e.preventDefault(); setDown(!!d); send({ k: "btn", id, d }); };
  const click = () => { send({ k: "btn", id, d: 1 }); setTimeout(() => send({ k: "btn", id, d: 0 }), 100); };
  return <button type="button" onClick={(e) => e.detail || click()} aria-label={typeof label === "string" ? label : id} style={buttonStyle(c, down, true)} onPointerDown={set(1)} onPointerUp={set(0)} onPointerCancel={set(0)} onPointerLeave={(e) => down && set(0)(e)} onContextMenu={(e) => e.preventDefault()}>{label}</button>;
}

export default function Controller({ code, relay, name: given = "", stun = "", colors: c = DARK }: Props) {
  const [phase, setPhase] = useState<Phase>("ask"), [name, setName] = useState(given), [why, setWhy] = useState("");
  const [layout, setLayout] = useState<Layout>({}), [me, setMe] = useState<Player>(), [rtt, setRtt] = useState(0), [text, setText] = useState<unknown>(null);
  const [tilt, setTilt] = useState(false), [motion, setMotion] = useState(false), [bpm, setBpm] = useState(0), [note, setNote] = useState("");
  const g = useRef<Guest>(undefined), stopHr = useRef<() => void>(undefined), last = useRef(0), left = useRef(0);
  const send = useCallback((m: Input) => void g.current?.send(m), []);
  useEffect(() => () => (g.current?.close(), left.current++, stopHr.current?.()), []);
  useEffect(() => { // iOS tells a page how far to keep from the camera only when it says it covers the screen
    const m = document.querySelector<HTMLMetaElement>("meta[name=viewport]"), was = m?.content ?? "";
    m?.setAttribute("content", `${was},viewport-fit=cover`);
    return () => m?.setAttribute("content", was);
  }, []);
  const unstrap = () => { left.current++; stopHr.current?.(); stopHr.current = undefined; setBpm(0); }; // out of the game: no strap, and none shown as connected
  useEffect(() => { if (phase !== "live") return; const t = setInterval(() => send({ k: "ping" }), 2000); return () => clearInterval(t); }, [phase, send]);

  const start = async () => {
    setWhy("");
    setPhase("wait");
    const on = (e: GuestEvent) => {
      if (e.e === "wait") setPhase("wait");
      else if (e.e === "connecting") setPhase("connecting");
      else if (e.e === "open") setPhase("live");
      else if (e.e === "layout") (setLayout(e.layout), setTilt(false), setMotion(false));
      else if (e.e === "players") setMe(e.list.find((p) => p.id === e.you));
      else if (e.e === "tell") setText(e.d);
      else if (e.e === "rtt") setRtt(Math.round(e.ms));
      else (setWhy(e.why), setPhase("end"), unstrap());
    };
    try {
      const R = (globalThis as { RTCPeerConnection?: Rtc }).RTCPeerConnection;
      if (!R) throw new Error(w("This device can't play live: it has no WebRTC"));
      const mine = left.current, guest = await join({ mail: httpMail(relay, code), rtc: R, code, name, ice: /^stuns?:[\w.:[\]-]+$/.test(stun) ? [{ urls: stun }] : [], on });
      if (mine !== left.current) return guest.close(); // the page closed meanwhile
      g.current = guest;
    } catch (e) {
      setWhy(String((e as Error).message ?? e));
      setPhase("end");
    }
  };

  // tilt and motion: the browser's sensors, 30 a second at most; iPhone asks first, and only a tap can raise the question
  const allow = async (kind: "DeviceOrientationEvent" | "DeviceMotionEvent") => {
    const D = (globalThis as unknown as Record<string, { requestPermission?: () => Promise<string> }>)[kind];
    return !D?.requestPermission || (await D.requestPermission()) === "granted";
  };
  const sensor = async (kind: "tilt" | "motion", on: boolean) => {
    if (on && !(await allow(kind === "tilt" ? "DeviceOrientationEvent" : "DeviceMotionEvent").catch(() => false))) return setNote(w("Motion is turned off for this page. Allow it in your browser's settings."));
    setNote("");
    (kind === "tilt" ? setTilt : setMotion)(on);
  };
  useEffect(() => {
    if (!tilt || !layout.tilt) return;
    const f = (e: DeviceOrientationEvent) => { const t = Date.now(); if (t - last.current > 33 && e.beta !== null) { last.current = t; send({ k: "tilt", a: round(e.alpha), b: round(e.beta), g: round(e.gamma) }); } };
    window.addEventListener("deviceorientation", f);
    return () => window.removeEventListener("deviceorientation", f);
  }, [tilt, layout.tilt, send]);
  useEffect(() => {
    if (!motion || !layout.motion) return;
    let t0 = 0;
    const f = (e: DeviceMotionEvent) => {
      const t = Date.now(), a = e.accelerationIncludingGravity, r = e.rotationRate;
      if (t - t0 > 33 && a) { t0 = t; send({ k: "motion", ax: round(a.x, 2), ay: round(a.y, 2), az: round(a.z, 2), rx: round(r?.alpha), ry: round(r?.beta), rz: round(r?.gamma) }); }
    };
    window.addEventListener("devicemotion", f);
    return () => window.removeEventListener("devicemotion", f);
  }, [motion, layout.motion, send]);
  const strap = async () => {
    const mine = left.current, here = () => mine === left.current; // the browser's picker can take longer than the player stays
    try {
      const off = await connectStrap((n) => { if (here()) { setBpm(n); send({ k: "hr", bpm: n }); } });
      if (!here()) return off();
      stopHr.current = off;
      setNote("");
    } catch (e) { setNote(String((e as Error).message ?? e)); }
  };

  const box: CSSProperties = { display: "flex", flexDirection: "column", gap: 12, height: "100dvh", overflowY: "auto", boxSizing: "border-box", padding: ["top", "right", "bottom", "left"].map((x) => `calc(16px + env(safe-area-inset-${x}))`).join(" "), background: c.bg, color: c.text, font: `16px ${font}`, touchAction: "manipulation", userSelect: "none", WebkitUserSelect: "none" };
  const btn = (on = false, big = false) => buttonStyle(c, on, big);
  const tapAt = (e: PE<HTMLDivElement>) => { const r = e.currentTarget.getBoundingClientRect(); send({ k: "tap", x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) }); };
  const pick = (id: string) => ({ onPointerDown: () => send({ k: "pick", id }), onClick: (e: { detail: number }) => e.detail || send({ k: "pick", id }) });
  const middle = () => send({ k: "tap", x: 0.5, y: 0.5 });
  const sensors = [layout.tilt, layout.motion, layout.hr].some(Boolean);
  const mapped = layout.pick?.some((p) => p.x !== undefined && p.y !== undefined);

  if (phase === "ask") return (
    <main style={box}>
      <h1 style={{ font: `700 24px ${font}`, margin: 0 }}>{w("Join the game")}</h1>
      <p style={{ color: c.muted, margin: 0 }}>{w("Code")} <b style={{ color: c.text }}>{code.match(/.{4}/g)?.join("-")}</b></p>
      <label style={{ display: "grid", gap: 6 }}>{w("Your name")}
        <input value={name} maxLength={24} onChange={(e) => setName(e.target.value)} style={{ font: `18px ${font}`, padding: 12, borderRadius: 12, border: `1px solid ${c.border}`, background: c.surface, color: c.text }} />
      </label>
      <button type="button" style={btn(true, true)} onClick={() => void start()}>{w("Join")}</button>
    </main>
  );
  if (phase !== "live") return (
    <main style={box} aria-live="polite">
      <h1 style={{ font: `700 24px ${font}`, margin: 0 }}>{phase === "end" ? w("You're out") : w("Joining…")}</h1>
      <p role={phase === "end" ? "alert" : "status"} style={{ margin: 0, color: phase === "end" ? c.danger : c.muted }}>{phase === "wait" ? w("Waiting for the host to let you in.") : phase === "connecting" ? w("Connecting to the screen.") : why}</p>
      {phase === "end" && <button type="button" style={btn(true)} onClick={() => (g.current?.close(), setPhase("ask"))}>{w("Try again")}</button>}
    </main>
  );
  return (
    <main style={box}>
      <header style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <span aria-hidden style={{ width: 14, height: 14, borderRadius: 7, background: SEATS[(me?.seat ?? 0) % 8] }} />
        <b style={{ flex: 1 }}>{me?.name ?? name}</b>
        <span style={{ color: c.muted }} aria-label={w("Round trip")}>{rtt ? `${rtt} ms` : ""}</span>
        <button type="button" style={btn()} onClick={() => (g.current?.close(), unstrap(), setPhase("ask"))}>{w("Leave")}</button>
      </header>
      {layout.title && <h1 style={{ font: `700 22px ${font}`, margin: 0 }}>{layout.title}</h1>}
      {text !== null && <p style={{ margin: 0, color: c.muted }}>{typeof text === "string" ? text : JSON.stringify(text)}</p>}
      {layout.pick && (mapped ? (
        <div style={{ position: "relative", width: "100%", aspectRatio: "1", maxHeight: "60dvh", flexShrink: 0, alignSelf: "center", background: c.surface, border: `1px solid ${c.border}`, borderRadius: 16 }}>
          {layout.pick.map((p) => <button key={p.id} type="button" disabled={p.off} aria-label={p.label ?? p.id} {...pick(p.id)} style={{ position: "absolute", left: `${(p.x ?? 0) * 100}%`, top: `${(p.y ?? 0) * 100}%`, transform: "translate(-50%,-50%)", width: 40, height: 40, borderRadius: 20, border: `2px solid ${p.off ? c.border : c.accent}`, background: p.c === undefined ? c.bg : SEATS[p.c], color: c.text, opacity: p.off ? 0.5 : 1, font: `700 12px ${font}`, padding: 0 }}>{p.label ?? ""}</button>)}
        </div>
      ) : (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>{layout.pick.map((p) => <button key={p.id} type="button" disabled={p.off} style={btn(false, true)} {...pick(p.id)}>{p.label ?? p.id}</button>)}</div>
      ))}
      {layout.tap && <div role="button" aria-label={w("Tap zone")} tabIndex={0} onClick={(e) => e.detail || middle()} onKeyDown={(e) => [" ", "Enter"].includes(e.key) && !e.repeat && (e.preventDefault(), middle())} onPointerDown={tapAt} onPointerMove={(e) => e.buttons && tapAt(e)} style={{ flex: 1, minHeight: 180, borderRadius: 16, border: `2px dashed ${c.border}`, background: c.surface, display: "grid", placeItems: "center", color: c.muted, touchAction: "none" }}>{w("Tap here")}</div>}
      <div style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "center", justifyContent: "center" }}>{/* the buttons go beside the pad on a phone held sideways, which is too low for both */}
      {layout.dpad && (
        <div style={{ display: "grid", gridTemplate: "repeat(3, min(76px, 15dvh)) / repeat(3, 76px)", gap: 8, touchAction: "none" }}>
          <span /><Hold send={send} c={c} id="up" label="▲" /><span />
          <Hold send={send} c={c} id="left" label="◀" /><span /><Hold send={send} c={c} id="right" label="▶" />
          <span /><Hold send={send} c={c} id="down" label="▼" /><span />
        </div>
      )}
      {[layout.buttons, sensors].some(Boolean) && <div style={{ flex: "1 1 300px", display: "grid", gap: 12 }}>
      {layout.buttons && <div style={{ display: "grid", gridTemplateColumns: `repeat(${Math.min(3, layout.buttons.length)}, 1fr)`, gap: 8 }}>{layout.buttons.map((b) => <Hold key={b.id} send={send} c={c} id={b.id} label={b.label} />)}</div>}
      {sensors && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
          {layout.tilt && <button type="button" style={btn(tilt)} aria-pressed={tilt} onClick={() => void sensor("tilt", !tilt)}>{tilt ? w("Tilt is on") : w("Turn on tilt")}</button>}
          {layout.motion && <button type="button" style={btn(motion)} aria-pressed={motion} onClick={() => void sensor("motion", !motion)}>{motion ? w("Motion is on") : w("Turn on motion")}</button>}
          {layout.hr && (strapSupported()
            ? <button type="button" style={btn(bpm > 0)} onClick={() => void strap()}>{bpm ? w("{n} beats a minute", { n: bpm }) : w("Connect a heart-rate strap")}</button>
            : <span style={{ color: c.muted }}>{w(NO_STRAP)}</span>)}
        </div>
      )}
      </div>}
      </div>
      {note && <p role="alert" style={{ margin: 0, color: c.danger }}>{note}</p>}
    </main>
  );
}
