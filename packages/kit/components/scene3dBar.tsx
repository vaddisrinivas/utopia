// The buttons under a Scene3D (ADR 0023): "View in your room" (the system AR viewer), "Enter VR" (WebXR, only where the browser has it) and "Cardboard" (a split screen with phone head look).
// Nothing here is for apps to write: `viewInRoom: true` and `vr: true` on the scene turn them on.
import { Linking, Modal, Pressable, Text, useWindowDimensions, View } from "react-native";
import { createElement, lazy, Suspense, useEffect, useRef, useState, type ComponentType, type ReactNode } from "react";
import type { Engine, Scene3DProps } from "@utopia/native/scene3dEngine";
import { startHeadLook } from "@utopia/native/headLook";
import { isWeb, pick } from "@utopia/util/platform";
import { NO_VIEWER, openInRoom, roomView, vrButtonFor, vrNote, type Scene } from "@utopia/blocks/scene3d";
import { w } from "@utopia/core/host";
import type { SceneDoc } from "@utopia/scene";
import { Guard } from "@utopia/core/Guard";
import { load } from "@utopia/util/loadPort";
import { theme } from "@utopia/theme/theme";
import { netFetch } from "@utopia/net/fetch";
const fetch = netFetch("shell");

/** The AR part's screen (ADR 0208). `doc`: the scene document (packages/scene) when the app has one: sounds, physics and what to keep. */
export type ArScreen = ComponentType<{ scene: Scene; doc?: SceneDoc; engine: Engine; onTap: (id: string) => void; onClose: () => void }>;
const NativeArModal = lazy(() => load("arScreen") as Promise<{ default: ArScreen }>);
const Scene3DView = lazy(() => import("@utopia/native/Scene3D") as Promise<{ default: ComponentType<Scene3DProps> }>);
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
/** Whether this phone app has a native AR view that can run (ARKit on iPhone and iPad, ARCore on Android): the view's own button then replaces the system viewers. */
function useNativeAr(on: boolean) {
  const [s, set] = useState("no");
  useEffect(() => { let gone = false; if (on && !isWeb()) void (async () => (await load("arView")).arSupport())().then((v) => !gone && set(v), () => undefined); return () => { gone = true; }; }, [on]); // a part that does not load counts as a phone without AR
  return s;
}
/** iPhone and iPad Safari have no WebXR; a link with rel="ar" opens the model in AR Quick Look instead (iPadOS says it is a Mac, with a touch screen). */
const quickLook = () => {
  const n = globalThis.navigator as Navigator | undefined;
  return isWeb() && !!n && (/iP(hone|ad|od)/.test(n.userAgent) || (n.platform === "MacIntel" && n.maxTouchPoints > 1));
};

/** AR Quick Look for a scene with no usdz of its own: the engine builds one (three's USDZExporter), and a blob link hands it to the viewer. Null while it builds; a note when it can't. */
function useBuilt(on: boolean | null, scene: Scene, engine: { current: Engine | null }): { url: string } | { note: string } | null {
  const [r, setR] = useState<{ url: string } | { note: string } | null>(null), key = JSON.stringify(scene.nodes);
  useEffect(() => {
    if (!on) return;
    let gone = false, url = "", timer: ReturnType<typeof setTimeout>;
    const go = () => {
      const e = engine.current;
      if (!e) { timer = setTimeout(go, 200); return; } // the picture is still starting
      e.file("usdz").then((b) => { if (gone) return; url = URL.createObjectURL(new Blob([b as BlobPart], { type: "model/vnd.usdz+zip" })); setR({ url }); }, (err: Error) => !gone && setR({ note: err.message }));
    };
    go();
    return () => { gone = true; clearTimeout(timer); if (url) URL.revokeObjectURL(url); setR(null); };
  }, [on, key]); // eslint-disable-line react-hooks/exhaustive-deps
  return r;
}

/** The cardboard screen draws the scene again, full screen, split in two. */
export function Scene3DBar({ scene, doc, still, hosts, engine, onProblem, onTap }: { scene: Scene; doc?: SceneDoc; still: boolean; hosts: readonly string[]; engine: { current: Engine | null }; onProblem: (message: string) => void; onTap?: (id: string) => void }) {
  const sup = useXrSupport(), native = useNativeAr(!!scene.viewInRoom), [arOpen, setArOpen] = useState(false), [arDead, setArDead] = useState(false), xr = sup.vr && scene.vr && vrButtonFor(globalThis.navigator?.userAgent ?? ""), webAr = sup.ar && scene.viewInRoom && !arDead, ql0 = quickLook() ? roomView(scene.nodes, "ios", hosts) : null, built = useBuilt(ql0 && "build" in ql0 && scene.viewInRoom, scene, engine), ql = ql0 && "build" in ql0 ? built : ql0, [card, setCard] = useState(false), [note, setNote] = useState(""), half = useRef<Engine | null>(null), stop = useRef<() => void>(() => undefined), { width, height } = useWindowDimensions();
  useEffect(() => () => stop.current(), []);
  const room = async () => {
    const viewer = pick({ ios: "ios" as const, android: "android" as const }, null);
    const head = async (u: string) => { const n = (await fetch(u, { method: "HEAD" })).headers.get("content-length"); return n ? Number(n) : undefined; };
    setNote((await openInRoom(roomView(scene.nodes, viewer, hosts), { head, open: Linking.openURL })) ?? "");
  };
  const start = () => { // from a tap: iOS Safari asks for motion only then
    let left = false; // before the sensor answered (the permission prompt was up)
    setCard(true); stop.current = () => { left = true; };
    startHeadLook((a, s) => half.current?.orient(a, s)).then((s) => { if (left) s(); else stop.current = s; });
  };
  const end = () => { stop.current(); stop.current = () => undefined; half.current?.orient(null); setCard(false); };
  const nativeAr = native !== "no" && scene.viewInRoom, noViewer = !pick({ ios: true, android: true }, false) && !sup.ar && !ql;
  if (!scene.vr && !scene.viewInRoom) return null;
  return (
    <View style={{ gap: theme.space(2), marginTop: theme.space(2) }}>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: theme.space(2) }}>
        {nativeAr ? <Btn label={w("View in your room")} press={() => { if (engine.current) setArOpen(true); else setNote("The scene is still loading"); }} /> : null}
        {scene.viewInRoom && !nativeAr && !noViewer && !sup.ar && !ql ? <Btn label={w("View in your room")} press={room} /> : null}
        {webAr ? <Btn label={w("View in your room")} press={() => { engine.current?.enterAR().catch((e: Error) => { setNote(e.message); setArDead(true); }); }} /> : null}
        {ql && "url" in ql ? createElement("a", { rel: "ar", href: ql.url, style: { ...linkStyle } }, createElement("img", { src: PIXEL, alt: "", width: 1, height: 1 }), w("View in your room")) : null}
        {xr ? <Btn label={w("Enter VR")} press={() => { engine.current?.enterXR().catch((e: Error) => setNote(e.message)); }} /> : null}
        {scene.vr ? <Btn label={w("Cardboard")} press={start} /> : null}
      </View>
      {ql && "note" in ql ? <Note>{ql.note}</Note> : null}
      {scene.viewInRoom && noViewer && !nativeAr ? <Note>{w(NO_VIEWER)}</Note> : null}
      {scene.vr ? <Note>{vrNote(still)}</Note> : null}
      {note ? <Note>{note}</Note> : null}
      {arOpen && engine.current ? <Guard note={w("This part couldn't open. The rest still works")}><Suspense fallback={null}><NativeArModal scene={scene} doc={doc} engine={engine.current} onTap={(id) => onTap?.(id)} onClose={() => setArOpen(false)} /></Suspense></Guard> : null}
      <Modal visible={card} animationType="fade" supportedOrientations={["landscape"]} onRequestClose={end}>
        <View style={{ flex: 1, backgroundColor: c.black }}>
          {card ? <DrawScene scene={{ ...scene, width: Math.round(width), height: Math.round(height), stereo: true, spin: 0 }} still={still} onEngine={(e) => { half.current = e; }} onProblem={onProblem} /> : null}
          <Pressable accessibilityRole="button" accessibilityLabel={w("Leave cardboard VR")} onPress={end} style={{ position: "absolute", top: theme.space(3), alignSelf: "center", padding: theme.space(2), borderRadius: theme.radius, backgroundColor: c.raised }}><Text style={{ color: c.text }}>{w("Exit")}</Text></Pressable>
        </View>
      </Modal>
    </View>
  );
}
