// ARScene: augmented reality as data (ADR 0023). Every prop is plain JSON bound to the app's values; ViroReact loads the first time a screen uses it,
// and where AR can't run (web, Mac, Windows, a phone without ARKit or ARCore) the scene says so in one line.
import { lazy, Suspense, useContext, useEffect, useMemo, useState, type ComponentType } from "react";
import { Text, View } from "react-native";
import type { ARProps } from "../../packages/native/ARPlayer";
import { parseImages, parseLights, parseNodes, srcBlocked } from "../utopia/scene3d";
import { withCtx } from "./draw";
import { Guard } from "./Guard";
import { KitBridge, KitHosts } from "./kit";
import type { ComponentRenderer } from "./Surface";
import { theme } from "./theme";

const ARPlayer = lazy(() => import("../../packages/native/ARPlayer") as Promise<{ default: ComponentType<ARProps> }>);
const Note = ({ children }: { children: string }) => <Text style={{ color: theme.color.muted }}>{children}</Text>;

/** ARScene: `nodes` placed on a tapped plane or on a tracked picture (`images`), moved, rotated and scaled by touch; a node's `onTap` runs the app's action (context `id`). The host's gate (permission `ar`, declared hosts, the 25 MB cap) runs through the native `arStart`. */
const ARScene: ComponentRenderer = ({ def, node }) => {
  const rt = useContext(KitBridge), hosts = useContext(KitHosts), [w, h] = [node.number(def.width) ?? 320, node.number(def.height) ?? 400];
  const key = JSON.stringify([node.resolve(def.nodes), node.resolve(def.images), node.resolve(def.lights)]);
  const { nodes, images, lights } = useMemo(() => { const [n, i, l] = JSON.parse(key); return { nodes: parseNodes(n), images: parseImages(i), lights: parseLights(l) }; }, [key]);
  const blocked = srcBlocked(nodes, images, hosts);
  const [state, setState] = useState<{ ok?: boolean; note?: string }>({});
  useEffect(() => {
    if (blocked.length) return;
    let gone = false;
    const models = [...nodes.map((n) => n.src), ...images.map((i) => i.src)].filter((s): s is string => !!s);
    Promise.resolve().then(() => rt ? rt.native("arStart", { models }) : Promise.reject(new Error("AR isn't available here"))).then(() => !gone && setState({ ok: true }), (e: Error) => !gone && setState({ note: e.message }));
    return () => { gone = true; };
  }, [key, rt]); // eslint-disable-line react-hooks/exhaustive-deps
  if (blocked.length) return <Note>{`AR blocked: ${new URL(blocked[0], "file:///").hostname || "that file"} isn't in this app's hosts`}</Note>;
  if (state.note) return <Note>{state.note}</Note>;
  const planes = ["horizontal", "vertical"].includes(node.string(def.planes)) ? (node.string(def.planes) as "horizontal" | "vertical") : "both";
  return (
    <View style={[{ width: w, height: h }, node.style]} {...node.a11y}>
      {state.ok && (
        <Guard note="AR isn't available here"><Suspense fallback={null}>
          <ARPlayer nodes={nodes} lights={lights} images={images} planes={planes} gestures={def.gestures !== false} size={[w, h]}
            onTap={(id) => { const t = nodes.find((n) => n.id === id)?.onTap; if (t) node.dispatch(withCtx(t, { id })); }} onError={(note) => setState({ note })} />
        </Suspense></Guard>
      )}
    </View>
  );
};
export const AR = { ARScene };
