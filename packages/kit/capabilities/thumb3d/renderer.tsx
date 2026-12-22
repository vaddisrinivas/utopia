// Thumb3D: a 3D item as a picture. The model's first frame is drawn once, off screen, and shown like an Image, so a list of them holds no live canvas per row
// (packages/native/thumb3d.web.ts; phones show the placeholder).
import { Image } from "expo-image";
import { useContext, useEffect, useMemo, useState } from "react";
import { Text, View } from "react-native";
import { tokens } from "@utopia/kit/components/draw";
import { glyph, KitHosts } from "@utopia/core/kit";
import type { ComponentRenderer } from "@utopia/core/Surface";
import { theme } from "@utopia/theme/theme";
import { parseScene, srcBlocked } from "@utopia/blocks/scene3d";
import { w as tw } from "@utopia/core/host";

const c = theme.color;
/** Thumb3D: `src` (a glb or gltf from the app or a declared host) or `nodes` (Scene3D's), `width` and `height` (default 96), `environment`, `background`, `camera` (position, target). `label` names it for screen readers. */
const Thumb3D: ComponentRenderer = ({ def, node }) => {
  const hosts = useContext(KitHosts), w = node.number(def.width) ?? 96, h = node.number(def.height) ?? w, [shot, setShot] = useState<{ key: string; uri: string }>();
  const key = JSON.stringify([node.resolve({ src: def.src, nodes: def.nodes, environment: def.environment, background: def.background, camera: def.camera }), w, h]);
  const uri = shot?.key === key ? shot.uri : undefined; // a picture belongs to the scene it was drawn for
  const scene = useMemo(() => {
    const [p] = JSON.parse(key) as [Record<string, unknown>];
    return parseScene({ width: w, height: h, background: "transparent", environment: p.environment, ...p, camera: { kind: "fixed", position: [1.6, 1.2, 2.4], ...(p.camera as object) }, nodes: typeof p.src === "string" ? [{ id: "m", kind: "model", src: p.src, size: 1.6 }] : p.nodes }, tokens());
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps -- `key` holds w and h
  const blocked = srcBlocked(scene.nodes, [], hosts).length > 0;
  useEffect(() => {
    if (blocked) return;
    let gone = false;
    import("@utopia/native/thumb3d").then((m) => m.thumb(key, scene)).then((u) => !gone && setShot({ key, uri: u }), () => undefined); // no picture: the placeholder stays
    return () => { gone = true; };
  }, [key, blocked]); // eslint-disable-line react-hooks/exhaustive-deps -- `scene` follows `key`
  if (blocked) return <Text style={{ color: c.muted }}>{tw("3D model blocked: its host isn't in this app's hosts")}</Text>;
  return (
    <View style={[{ width: w, height: h, borderRadius: theme.radius, backgroundColor: c.raised, overflow: "hidden", alignItems: "center", justifyContent: "center" }, node.style]} role="img" aria-label={node.string(def.label)} {...node.a11y}>
      {uri ? <Image source={{ uri }} style={{ width: w, height: h }} contentFit="contain" /> : glyph("cube-outline", Math.min(w, h) * 0.45, c.muted)}
    </View>
  );
};
export const THUMB3D: Record<string, ComponentRenderer> = { Thumb3D };
