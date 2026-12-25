// ARScene: augmented reality as data (ADR 0023, ADR 0049). It is a Scene3D with "View in your room" on: the one three.js engine draws it, and AR is the native view in the phone apps (modules/utopia-ar: ARKit + RealityKit, ARCore + SceneView, fed files by the same engine),
// WebXR (Android Chrome, Quest, headsets), AR Quick Look (Safari on iPhone and iPad) or Scene Viewer. No second engine; where none of those exist the scene still shows in 3D.
import { useContext, useEffect, useMemo, useState } from "react";
import { Text } from "react-native";
import { parseImages, parseNodes, srcBlocked } from "@utopia/blocks/scene3d";
import { hostName } from "@utopia/blocks/draw";
import { DRAW } from "@utopia/kit/components/draw";
import { KitBridge, KitHosts } from "@utopia/core/kit";
import type { ComponentRenderer } from "@utopia/core/Surface";
import { theme } from "@utopia/theme/theme";

const Note = ({ children }: { children: string }) => <Text style={{ color: theme.color.muted }}>{children}</Text>;

/** ARScene: the same `nodes`, `lights` and `onTap` as Scene3D (metres), placed in the room by the native view (phone apps) or the system viewer; `images`, `anchor` and `gestures` are real in the native view. The host's gate (permission `ar`, declared hosts, the 25 MB cap) runs through the native `arStart`. */
const ARScene: ComponentRenderer = ({ def, node }) => {
  const rt = useContext(KitBridge), hosts = useContext(KitHosts), Scene = DRAW.Scene3D;
  const key = JSON.stringify([node.resolve(def.nodes), node.resolve(def.images)]);
  const { nodes, images } = useMemo(() => { const [n, i] = JSON.parse(key); return { nodes: parseNodes(n), images: parseImages(i) }; }, [key]);
  const blocked = srcBlocked(nodes, images, hosts);
  const [state, setState] = useState<{ ok?: boolean; note?: string }>({});
  useEffect(() => {
    if (blocked.length) return;
    let gone = false;
    const models = [...nodes.map((n) => n.src), ...images.map((i) => i.src)].filter((s): s is string => !!s);
    Promise.resolve().then(() => rt ? rt.native("arStart", { models }) : Promise.reject(new Error("AR isn't available here"))).then(() => !gone && setState({ ok: true }), (e: Error) => !gone && setState({ note: e.message }));
    return () => { gone = true; };
  }, [key, rt]); // eslint-disable-line react-hooks/exhaustive-deps
  if (blocked.length) return <Note>{`AR blocked: ${hostName(blocked[0])} isn't in this app's hosts`}</Note>;
  if (state.note) return <Note>{state.note}</Note>;
  return state.ok ? <Scene def={{ ...def, height: def.height ?? 400, viewInRoom: true }} node={node} /> : null;
};
export const AR = { ARScene };
