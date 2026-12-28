// The scene as a USDZ (iPhone, iPad: AR Quick Look or ARKit) or glb (Android: ARCore) file, built on the device when no file is given (ADR 0049). Cached by the scene's hash.
// No DOM in the core: web hands the bytes to `<a rel=ar>` (scene3dBar.tsx), a native AR module reads the same bytes.
import type * as THREE from "three/webgpu";
import { MAX_MODEL_BYTES } from "@utopia/blocks/scene3d";
import { hash32 } from "@utopia/util/hash";

const cache = new Map<string, Promise<Uint8Array>>(), KEEP = 4;
/** A short key for any JSON-able value (FNV-1a), so the same scene is exported once. */
export const hashOf = (v: unknown) => hash32(JSON.stringify(v) ?? "").toString(36);
/** The native AR view's scene string with each sound from a web address kept in the cache: an iPhone plays only a file. One that can't be fetched or kept stays as it is, and the scene opens without it. */
export async function arSounds(scene: string, get: (url: string) => Promise<Response>, save: (name: string, bytes: Uint8Array) => Promise<string>): Promise<string> {
  const s = JSON.parse(scene) as { audio: { uri: string }[] };
  await Promise.all(s.audio.filter((x) => /^https?:/i.test(x.uri)).map(async (x) => {
    const r = await get(x.uri).catch(() => null);
    const bytes = r?.ok ? await r.arrayBuffer().catch(() => null) : null;
    if (bytes) x.uri = await save(`ar-sound-${hashOf(x.uri)}.${/\.(\w{2,4})(?:[?#]|$)/.exec(x.uri)?.[1] ?? "mp3"}`, new Uint8Array(bytes)).catch(() => x.uri); // no room in the cache
  }));
  return JSON.stringify(s);
}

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
    try { bytes = kind === "usdz" ? await new (await import("three/addons/exporters/USDZExporter.js")).USDZExporter().parseAsync(copy as never) : new Uint8Array((await new (await import("three/addons/exporters/GLTFExporter.js")).GLTFExporter().parseAsync(copy as never, { binary: true })) as ArrayBuffer); } /* exporters load on the first AR export, not with hashOf at startup */ catch { throw new Error("Couldn't build this scene for AR"); }
    if (!bytes.byteLength) throw new Error("Couldn't build this scene for AR");
    if (bytes.byteLength > max) throw new Error(`This scene is ${Math.ceil(bytes.byteLength / 1048576)} MB for AR; the limit is ${Math.floor(max / 1048576)} MB`);
    return bytes;
  })();
  work.catch(() => cache.delete(key)); // a failure isn't remembered
  cache.set(key, work);
  while (cache.size > KEEP) cache.delete(cache.keys().next().value as string);
  return work;
}
