// The buttons under a Scene3D (ADR 0023): "View in your room" (the system AR viewer), "Enter VR" (WebXR, only where the browser has it) and "Cardboard" (a split screen with phone head look).
// Nothing here is for apps to write: `viewInRoom: true` and `vr: true` on the scene turn them on.
import { Linking, Modal, Pressable, Text, useWindowDimensions, View } from "react-native";
import { createElement, lazy, Suspense, useEffect, useRef, useState, type ComponentType, type ReactNode } from "react";
import type { Engine, Scene3DProps } from "../../packages/native/scene3dEngine";
import { startHeadLook } from "../../packages/native/headLook";
import { isWeb, pick } from "../utopia/platform";
import { NO_VIEWER, openInRoom, roomView, vrButtonFor, vrNote, type Scene } from "../utopia/scene3d";
import { w } from "../shell/strings/localize";
import { Guard } from "./Guard";
import { theme } from "./theme";

const Scene3DView = lazy(() => import("../../packages/native/Scene3D") as Promise<{ default: ComponentType<Scene3DProps> }>);
const c = theme.color;
/** The 3D picture itself (three.js loads on first use); where it can't run, one line says so, or `fallback` (a Plot3D's flat chart) shows instead. */
export const DrawScene = ({ fallback, ...p }: Scene3DProps & { fallback?: ReactNode }) => <Guard note="3D isn't available here" fallback={fallback}><Suspense fallback={null}><Scene3DView {...p} /></Suspense></Guard>;
const Btn = ({ label, on, press }: { label: string; on?: boolean; press: () => void }) => (
  <Pressable accessibilityRole="button" onPress={press} style={{ paddingHorizontal: theme.space(3), paddingVertical: theme.space(2), borderRadius: theme.radius, backgroundColor: on ? c.accent : c.raised, borderWidth: 1, borderColor: c.border }}>
    <Text style={{ color: on ? c.accentText : c.text }}>{label}</Text>
  </Pressable>
);
const PIXEL = "data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==";
const linkStyle = { padding: `${theme.space(2)}px ${theme.space(3)}px`, borderRadius: theme.radius, backgroundColor: c.raised, border: `1px solid ${c.border}`, color: c.text, textDecoration: "none", display: "inline-flex", alignItems: "center" };
const Note = ({ children }: { children: string }) => <Text style={{ color: c.muted }}>{children}</Text>;

type Xr = { isSessionSupported?: (m: string) => Promise<boolean> };
/** Whether this browser can start a WebXR immersive-vr session (Quest, Vision Pro, others) or immersive-ar one (Android Chrome, Quest); false everywhere else, so the buttons stay hidden. */
function useXrSupport(): { vr: boolean; ar: boolean } {
  const [ok, setOk] = useState({ vr: false, ar: false });
  useEffect(() => {
    const xr = isWeb() ? (globalThis.navigator as unknown as { xr?: Xr } | undefined)?.xr : undefined;
    let gone = false;
    for (const k of ["vr", "ar"] as const) xr?.isSessionSupported?.(`immersive-${k}`).then((v) => { if (!gone && v) setOk((o) => ({ ...o, [k]: true })); }, () => undefined);
    return () => { gone = true; };
  }, []);
  return ok;
}
/** iPhone and iPad Safari have no WebXR; a link with rel="ar" opens the model in AR Quick Look instead (iPadOS says it is a Mac, with a touch screen). */
const quickLook = () => {
  const n = globalThis.navigator as Navigator | undefined;
  return isWeb() && !!n && (/iP(hone|ad|od)/.test(n.userAgent) || (n.platform === "MacIntel" && n.maxTouchPoints > 1));
};

/** The cardboard screen draws the scene again, full screen, split in two. */
export function Scene3DBar({ scene, still, hosts, engine, onProblem }: { scene: Scene; still: boolean; hosts: readonly string[]; engine: { current: Engine | null }; onProblem: (message: string) => void }) {
  const sup = useXrSupport(), [arDead, setArDead] = useState(false), xr = sup.vr && scene.vr && vrButtonFor(globalThis.navigator?.userAgent ?? ""), webAr = sup.ar && scene.viewInRoom && !arDead, ql = quickLook() ? roomView(scene.nodes, "ios", hosts) : null, [card, setCard] = useState(false), [note, setNote] = useState(""), half = useRef<Engine | null>(null), stop = useRef<() => void>(() => undefined), { width, height } = useWindowDimensions();
  useEffect(() => () => stop.current(), []);
  const room = async () => {
    const viewer = pick({ ios: "ios" as const, android: "android" as const }, null);
    const head = async (u: string) => { const n = (await fetch(u, { method: "HEAD" })).headers.get("content-length"); return n ? Number(n) : undefined; };
    setNote((await openInRoom(roomView(scene.nodes, viewer, hosts), { head, open: Linking.openURL })) ?? "");
  };
  const start = () => { // from a tap: iOS Safari asks for motion only then
    setCard(true);
    startHeadLook((a, s) => half.current?.orient(a, s)).then((s) => { stop.current = s; });
  };
  const end = () => { stop.current(); stop.current = () => undefined; half.current?.orient(null); setCard(false); };
  const noViewer = !pick({ ios: true, android: true }, false) && !sup.ar && !ql;
  if (!scene.vr && !scene.viewInRoom) return null;
  return (
    <View style={{ gap: theme.space(2), marginTop: theme.space(2) }}>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: theme.space(2) }}>
        {scene.viewInRoom && !noViewer && !sup.ar && !ql ? <Btn label={w("View in your room")} press={room} /> : null}
        {webAr ? <Btn label={w("View in your room")} press={() => { engine.current?.enterAR().catch((e: Error) => { setNote(e.message); setArDead(true); }); }} /> : null}
        {ql && "url" in ql ? createElement("a", { rel: "ar", href: ql.url, style: { ...linkStyle } }, createElement("img", { src: PIXEL, alt: "", width: 1, height: 1 }), w("View in your room")) : null}
        {xr ? <Btn label={w("Enter VR")} press={() => { engine.current?.enterXR().catch((e: Error) => setNote(e.message)); }} /> : null}
        {scene.vr ? <Btn label={w("Cardboard")} press={start} /> : null}
      </View>
      {ql && "note" in ql ? <Note>{ql.note}</Note> : null}
      {scene.viewInRoom && noViewer ? <Note>{w(NO_VIEWER)}</Note> : null}
      {scene.vr ? <Note>{vrNote(still)}</Note> : null}
      {note ? <Note>{note}</Note> : null}
      <Modal visible={card} animationType="fade" supportedOrientations={["landscape"]} onRequestClose={end}>
        <View style={{ flex: 1, backgroundColor: c.black }}>
          {card ? <DrawScene scene={{ ...scene, width: Math.round(width), height: Math.round(height), stereo: true, spin: 0 }} still={still} onEngine={(e) => { half.current = e; }} onProblem={onProblem} /> : null}
          <Pressable accessibilityRole="button" accessibilityLabel={w("Leave cardboard VR")} onPress={end} style={{ position: "absolute", top: theme.space(3), alignSelf: "center", padding: theme.space(2), borderRadius: theme.radius, backgroundColor: c.raised }}><Text style={{ color: c.text }}>{w("Exit")}</Text></Pressable>
        </View>
      </Modal>
    </View>
  );
}
