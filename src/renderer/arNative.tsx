// "View in your room" on the phone apps: a full-screen native AR view (ARKit + RealityKit on iPhone and iPad, ARCore + SceneView on Android; modules/utopia-ar).
// The one 3D engine builds the scene as a USDZ (iOS) or glb (Android) per anchor; the native view finds surfaces, places it at real size, tracks pictures, and reports taps (ADR 0049).
import * as ImagePicker from "expo-image-picker";
import { File, Paths } from "expo-file-system";
import { useEffect, useState } from "react";
import { Modal, Pressable, Text, View } from "react-native";
import type { Engine } from "../../packages/native/scene3dEngine";
import { hashOf } from "../../packages/native/sceneExport";
import { NativeAr, type ArFile, type ArImage, type ArStatus } from "../../packages/native/arNative";
import { pick } from "../../packages/device/platform";
import type { Scene } from "../../packages/blocks/scene3d";
import { w } from "../shell/strings/localize";
import { netFetch } from "../../packages/net/fetch";
import { theme } from "./theme";
const fetch = netFetch("shell");
const c = theme.color;

const SAY: Record<ArStatus["state"], string> = { scanning: "Move your phone slowly to find a surface", ready: "Tap a surface to place it", placed: "Drag to move, twist to turn, pinch to resize", tracking: "Point at the picture", error: "AR stopped" };
const save = (name: string, bytes: Uint8Array) => { const f = new File(Paths.cache, name); f.create({ overwrite: true }); f.write(bytes); return f.uri; };

/** The files and pictures the native view needs, written to the cache (named by the scene's hash, so the same scene is written once). */
async function prepare(scene: Scene, engine: Engine): Promise<{ files: ArFile[]; images: ArImage[] }> {
  const kind = pick({ ios: "usdz" as const, android: "glb" as const }, "glb"), key = hashOf([kind, scene.nodes.map((n) => [n.id, n.anchor])]);
  const files = (await engine.arFiles(kind)).map((f, i) => ({ anchor: f.anchor, ids: f.ids, path: save(`ar-${key}-${i}.${kind}`, f.bytes) }));
  const images = await Promise.all((scene.ar?.images ?? []).map(async (im, i) => ({ id: im.id, width: im.width, path: save(`ar-${key}-image${i}`, new Uint8Array(await (await fetch(im.src)).arrayBuffer())) })));
  return { files, images };
}

/** The AR screen for a scene: asks for the camera, builds the files, shows the native view with a close button. `onTap` hears a node's id. */
export function NativeArModal({ scene, engine, onTap, onClose }: { scene: Scene; engine: Engine; onTap: (id: string) => void; onClose: () => void }) {
  const [ready, setReady] = useState<{ files: ArFile[]; images: ArImage[] } | null>(null), [status, setStatus] = useState<ArStatus>({ state: "scanning" }), [problem, setProblem] = useState("");
  useEffect(() => {
    let gone = false;
    (async () => {
      if (!(await ImagePicker.requestCameraPermissionsAsync()).granted) throw new Error("AR needs the camera; allow it in Settings");
      const r = await prepare(scene, engine);
      if (!gone) setReady(r);
    })().catch((e: Error) => !gone && setProblem(e.message));
    return () => { gone = true; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- one session per open
  const say = problem || (status.state === "error" ? status.note ?? SAY.error : SAY[status.state]);
  return (
    <Modal visible animationType="fade" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: c.black }}>
        {NativeAr && ready ? <NativeAr style={{ flex: 1 }} files={ready.files} images={ready.images} planes={scene.ar?.planes ?? "both"} gestures={scene.ar?.gestures ?? true} onTap={(e) => onTap(e.nativeEvent.id)} onStatus={(e) => setStatus(e.nativeEvent)} /> : null}
        <View pointerEvents="box-none" style={{ position: "absolute", top: theme.space(10), left: 0, right: 0, alignItems: "center", gap: theme.space(2) }}>
          <Pressable accessibilityRole="button" accessibilityLabel={w("Leave AR")} onPress={onClose} style={{ padding: theme.space(2), borderRadius: theme.radius, backgroundColor: c.raised }}><Text style={{ color: c.text }}>{w("Exit")}</Text></Pressable>
          <Text style={{ color: c.white, textAlign: "center", paddingHorizontal: theme.space(4) }}>{w(say)}</Text>
        </View>
      </View>
    </Modal>
  );
}
