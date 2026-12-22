// "View in your room" on the phone apps: a full-screen native AR view (ARKit + RealityKit on iPhone and iPad, ARCore + SceneView on Android; modules/utopia-ar).
// The one 3D engine builds the scene as a USDZ (iOS) or glb (Android) per anchor; the native view finds surfaces, places it at real size, tracks pictures, and reports taps (ADR 0049).
import { device } from "@utopia/native/registry";
import { useEffect, useMemo, useState } from "react";
import { Modal, Pressable, Text, View } from "react-native";
import type { Engine } from "@utopia/native/scene3dEngine";
import { hashOf } from "@utopia/native/sceneExport";
import { arSaveWorld, NativeAr, type ArFile, type ArImage, type ArStatus } from "@utopia/native/arNative";
import { pick } from "@utopia/util/platform";
import type { Scene } from "@utopia/blocks/scene3d";
import { arScene, type ArPhysicsOpts } from "@utopia/scene/native";
import type { SceneDoc } from "@utopia/scene";
import { w } from "@utopia/core/host";
import { netFetch } from "@utopia/net/fetch";
import { theme } from "@utopia/theme/theme";
const fetch = netFetch("shell");
const c = theme.color;

/** The `scene` string the native view reads: sounds, physics bodies and `persist` of the scene document (empty lists when an app has none). */
export const arSceneJson = (doc?: SceneDoc, physics?: ArPhysicsOpts) => JSON.stringify(arScene(doc ?? { version: 1, mode: "ar", entities: [] }, {}, physics));
const SAY: Record<ArStatus["state"], string> = { scanning: "Move your phone slowly to find a surface", ready: "Tap a surface to place it", placed: "Drag to move, twist to turn, pinch to resize", tracking: "Point at the picture", error: "AR stopped" };
const save = (name: string, bytes: Uint8Array) => device.saveCache(name, bytes);

/** The files and pictures the native view needs, written to the cache (named by the scene's hash, so the same scene is written once). */
async function prepare(scene: Scene, engine: Engine): Promise<{ files: ArFile[]; images: ArImage[] }> {
  const kind = pick({ ios: "usdz" as const, android: "glb" as const }, "glb"), key = hashOf([kind, scene.nodes.map((n) => [n.id, n.anchor])]);
  const files = await Promise.all((await engine.arFiles(kind)).map(async (f, i) => ({ anchor: f.anchor, ids: f.ids, path: await save(`ar-${key}-${i}.${kind}`, f.bytes) })));
  const images = await Promise.all((scene.ar?.images ?? []).map(async (im, i) => ({ id: im.id, width: im.width, path: await save(`ar-${key}-image${i}`, new Uint8Array(await (await fetch(im.src)).arrayBuffer())) })));
  return { files, images };
}

/** The AR screen for a scene: asks for the camera, builds the files, shows the native view with a close button. `onTap` hears a node's id. */
export function NativeArModal({ scene, doc, engine, onTap, onClose }: { scene: Scene; /** the scene document (packages/scene) when the app has one: sounds, physics and what to keep */ doc?: SceneDoc; engine: Engine; onTap: (id: string) => void; onClose: () => void }) {
  const sceneJson = useMemo(() => arSceneJson(doc), [doc]), [ready, setReady] = useState<{ files: ArFile[]; images: ArImage[] } | null>(null), [status, setStatus] = useState<ArStatus>({ state: "scanning" }), [problem, setProblem] = useState("");
  useEffect(() => {
    let gone = false;
    (async () => {
      if (!(await device.cameraAllowed())) throw new Error("AR needs the camera; allow it in Settings"); // error-ok: caught by the AR screen, which shows its own message
      const r = await prepare(scene, engine);
      if (!gone) setReady(r);
    })().catch((e: Error) => !gone && setProblem(e.message));
    return () => { gone = true; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- one session per open
  const say = problem || (status.state === "error" ? status.note ?? SAY.error : SAY[status.state]);
  return (
    <Modal visible animationType="fade" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: c.black }}>
        {NativeAr && ready ? <NativeAr style={{ flex: 1 }} files={ready.files} images={ready.images} planes={scene.ar?.planes ?? "both"} gestures={scene.ar?.gestures ?? true} scene={sceneJson} onTap={(e) => { onTap(e.nativeEvent.id); if (doc?.persist?.key) void arSaveWorld(); }} onStatus={(e) => { setStatus(e.nativeEvent); if (e.nativeEvent.state === "placed" && doc?.persist?.key) void arSaveWorld(); }} /> : null}
        <View pointerEvents="box-none" style={{ position: "absolute", top: theme.space(10), left: 0, right: 0, alignItems: "center", gap: theme.space(2) }}>
          <Pressable accessibilityRole="button" accessibilityLabel={w("Leave AR")} onPress={onClose} style={{ padding: theme.space(2), borderRadius: theme.radius, backgroundColor: c.raised }}><Text style={{ color: c.text }}>{w("Exit")}</Text></Pressable>
          <Text style={{ color: c.white, textAlign: "center", paddingHorizontal: theme.space(4) }}>{w(say)}</Text>
        </View>
      </View>
    </Modal>
  );
}
