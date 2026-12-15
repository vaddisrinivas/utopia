// The scene as a USDZ (iPhone, iPad: AR Quick Look or ARKit) or glb (Android: ARCore) file, built on the device when no file is given (ADR 0049). Cached by the scene's hash.
// No DOM in the core: web hands the bytes to `<a rel=ar>` (scene3dBar.tsx), a native AR module reads the same bytes.
import type * as THREE from "three/webgpu";
import { GLTFExporter } from "three/addons/exporters/GLTFExporter.js";
import { USDZExporter } from "three/addons/exporters/USDZExporter.js";
import { MAX_MODEL_BYTES } from "../blocks/scene3d";

const cache = new Map<string, Promise<Uint8Array>>(), KEEP = 4;
/** A short key for any JSON-able value (FNV-1a), so the same scene is exported once. */
export const hashOf = (v: unknown) => { let h = 2166136261; for (const c of JSON.stringify(v) ?? "") h = Math.imul(h ^ c.charCodeAt(0), 16777619); return (h >>> 0).toString(36); };

/** The USDZ or glb bytes of `root` (or, with `anchor`, only the nodes it places) at the origin, identity pose, in metres. Rejects with a plain reason when empty or over the model size cap. */
/** The nodes of `root` placed by `anchor` ("plane" unless a node says "image:<id>"), and which anchors there are. */
export const partsOf = (root: THREE.Object3D, anchor: string) => root.children.filter((o) => o.userData.id !== undefined && (o.userData.anchor ?? "plane") === anchor);
export const anchorsOf = (root: THREE.Object3D) => [...new Set(root.children.filter((o) => o.userData.id !== undefined).map((o) => (o.userData.anchor as string | undefined) ?? "plane"))];
export type FileKind = "usdz" | "glb";
export function sceneFile(root: THREE.Object3D, kind: FileKind, key: string, max = MAX_MODEL_BYTES, anchor?: string): Promise<Uint8Array> {
  key = `${kind}:${anchor ?? ""}:${key}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const work = (async () => {
    const copy = root.clone();
    copy.position.set(0, 0, 0); copy.quaternion.identity(); copy.scale.set(1, 1, 1); copy.visible = true; // not where the person spun or placed it
    if (anchor !== undefined) { // only that anchor's nodes, each (and everything in it) named n<i> so a native tap can say which node
      const keep = partsOf(copy, anchor);
      for (const c of [...copy.children]) if (!keep.includes(c)) copy.remove(c);
      keep.forEach((c, i) => c.traverse((o) => { o.name = `n${i}`; }));
    }
    let n = 0;
    copy.traverse((o) => { if ((o as THREE.Mesh).isMesh) n++; });
    if (!n) throw new Error("There is nothing in this scene to show in your room");
    let bytes: Uint8Array;
    try { bytes = kind === "usdz" ? await new USDZExporter().parseAsync(copy as never) : new Uint8Array((await new GLTFExporter().parseAsync(copy as never, { binary: true })) as ArrayBuffer); } catch { throw new Error("Couldn't build this scene for AR"); }
    if (!bytes.byteLength) throw new Error("Couldn't build this scene for AR");
    if (bytes.byteLength > max) throw new Error(`This scene is ${Math.ceil(bytes.byteLength / 1048576)} MB for AR; the limit is ${Math.floor(max / 1048576)} MB`);
    return bytes;
  })();
  work.catch(() => cache.delete(key)); // a failure isn't remembered
  cache.set(key, work);
  while (cache.size > KEEP) cache.delete(cache.keys().next().value as string);
  return work;
}
