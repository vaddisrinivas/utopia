import { Camera } from "expo-camera";
import { useEffect, useMemo, useState } from "react";
import { View } from "react-native";
import {
  Viro3DObject, ViroAmbientLight, ViroARImageMarker, ViroARPlaneSelector, ViroARScene, ViroARSceneNavigator, ViroARTrackingTargets, ViroBox, ViroDirectionalLight, ViroMaterials,
  ViroOmniLight, ViroQuad, ViroSphere, ViroText,
} from "@reactvision/react-viro";
import { PRESETS, type Light3D, type Node3D, type TrackedImage } from "../../src/utopia/scene3d";

export type ARProps = { nodes: Node3D[]; lights: Light3D[]; images: TrackedImage[]; planes: "horizontal" | "vertical" | "both"; gestures: boolean; size: [number, number]; onTap: (id: string) => void; onError: (message: string) => void };
const PLANES = { horizontal: "Horizontal", vertical: "Vertical", both: "Both" } as const;
const made = new Set<string>();
/** A Viro material for a node's look (made once per look): a preset, or a colour with roughness and opacity. */
const look = (n: Node3D) => {
  const m = { ...PRESETS[n.material?.preset ?? ""], ...Object.fromEntries(Object.entries(n.material ?? {}).filter(([, v]) => v !== undefined)) } as { color?: string; metal?: number; rough?: number; opacity?: number };
  const name = JSON.stringify(m);
  if (!made.has(name)) { made.add(name); ViroMaterials.createMaterials({ [name]: { lightingModel: "Blinn", diffuseColor: m.color ?? "#cbd5e1", shininess: 1 - (m.rough ?? 0.5), metalness: m.metal ?? 0, roughness: m.rough ?? 0.5, alpha: m.opacity ?? 1 } }); }
  return [name];
};

/** One node: its shape or model, and (with gestures) drag to move, pinch to scale, twist to rotate. Sizes are metres, rotation degrees. */
function Item({ n, gestures, onTap }: { n: Node3D; gestures: boolean; onTap: (id: string) => void }) {
  const [k, setK] = useState(1), [turn, setTurn] = useState(0);
  const [w, h, l] = n.size ?? [0.1, 0.1, 0.1], s = n.scale ?? [1, 1, 1], r = n.rotation ?? [0, 0, 0];
  const common = {
    position: n.position ?? [0, 0, 0], scale: s.map((x) => x * k) as [number, number, number], rotation: [r[0], r[1] + turn, r[2]] as [number, number, number], materials: look(n),
    onClick: () => onTap(n.id),
    ...(gestures && { dragType: "FixedToWorld" as const, onDrag: () => undefined, onPinch: (st: number, f: number) => st === 3 && setK(k * f), onRotate: (st: number, f: number) => st === 3 && setTurn(turn - f) }),
  };
  if (n.kind === "model" && n.src) return <Viro3DObject {...common} source={{ uri: n.src }} type={/\.gltf(\?.*)?$/i.test(n.src) ? "GLTF" : "GLB"} animation={n.animation ? { name: n.animation, run: true, loop: true } : undefined} />;
  if (n.kind === "sphere") return <ViroSphere {...common} radius={w / 2} />;
  if (n.kind === "plane") return <ViroQuad {...common} width={w} height={h} />;
  if (n.kind === "text") return <ViroText {...common} text={n.text ?? ""} width={n.size?.[0] ?? 0.4} height={n.size?.[1] ?? 0.1} style={{ fontSize: 30, color: n.material?.color ?? "#ffffff" }} />;
  return <ViroBox {...common} width={w} height={h} length={l} />; // box, and cylinder (ViroReact has none, so it is drawn as a box of the same size)
}

/** Lights, planes to tap and pictures to track, from the scene the app described. */
function Scene({ sceneNavigator }: { sceneNavigator: { viroAppProps: ARProps } }) {
  const { nodes, lights, images, planes, gestures, onTap } = sceneNavigator.viroAppProps;
  const item = (n: Node3D) => <Item key={n.id} n={n} gestures={gestures} onTap={onTap} />;
  const onPlane = nodes.filter((n) => !n.anchor || n.anchor === "plane");
  return (
    <ViroARScene>
      {(lights.length ? lights : [{ kind: "ambient" as const }]).map((x, i) => x.kind === "directional" ? <ViroDirectionalLight key={i} color={x.color ?? "#ffffff"} intensity={x.intensity ?? 1000} direction={x.direction ?? [0, -1, -0.5]} />
        : x.kind === "point" ? <ViroOmniLight key={i} color={x.color ?? "#ffffff"} intensity={x.intensity ?? 1000} position={x.position ?? [0, 1, 0]} attenuationStartDistance={5} attenuationEndDistance={10} />
        : <ViroAmbientLight key={i} color={x.color ?? "#ffffff"} intensity={x.intensity ?? 400} />)}
      {onPlane.length > 0 && <ViroARPlaneSelector alignment={PLANES[planes]}>{onPlane.map(item)}</ViroARPlaneSelector>}
      {images.map((i) => <ViroARImageMarker key={i.id} target={i.id}>{nodes.filter((n) => n.anchor === `image:${i.id}`).map(item)}</ViroARImageMarker>)}
    </ViroARScene>
  );
}

/** Phones: ViroReact (ARKit, ARCore). Asks for the camera first; planes are detected and tapped to place, pictures are tracked, nodes move, rotate and scale by touch. */
export default function ARPlayer(props: ARProps) {
  const [camera, setCamera] = useState<boolean | null>(null), tracked = JSON.stringify(props.images), [nodes, setNodes] = useState<Node3D[] | null>(null), list = JSON.stringify(props.nodes);
  useEffect(() => { // models the app keeps ("media:…") become this device's file
    let gone = false;
    const own = async (ns: Node3D[]): Promise<Node3D[]> => Promise.all(ns.map(async (n) => ({ ...n, src: n.src?.startsWith("media:") ? await import("./device").then((d) => d.modelUri(n.src!)) : n.src, children: n.children && (await own(n.children)) })));
    own(JSON.parse(list) as Node3D[]).then((n) => !gone && setNodes(n), (e: Error) => !gone && props.onError(e.message));
    return () => { gone = true; };
  }, [list]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => void Camera.requestCameraPermissionsAsync().then((r) => setCamera(r.granted), () => setCamera(false)), []);
  useEffect(() => { if (camera === false) props.onError("Camera access is off, so AR can't start"); }, [camera]); // eslint-disable-line react-hooks/exhaustive-deps
  const ready = useMemo(() => {
    const images = JSON.parse(tracked) as TrackedImage[];
    if (images.length) ViroARTrackingTargets.createTargets(Object.fromEntries(images.map((i) => [i.id, { source: { uri: i.src }, orientation: "Up", physicalWidth: i.width }])));
    return true;
  }, [tracked]);
  if (!camera || !ready || !nodes) return null;
  return <View style={{ width: props.size[0], height: props.size[1], overflow: "hidden" }}><ViroARSceneNavigator autofocus initialScene={{ scene: Scene as never }} viroAppProps={{ ...props, nodes }} style={{ flex: 1 }} /></View>;
}
