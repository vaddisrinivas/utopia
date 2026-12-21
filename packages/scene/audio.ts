// Spatial audio and physics hints for the Echo game and AR sports. The model is WebAudio's inverse distance; a native viewer applies the same numbers
// (AVAudioEnvironmentNode on iOS, the platform spatializer on Android), so a scene sounds alike everywhere.
import { worldPoses, type Entity, type Poses, type SceneDoc } from "./index";
import type { NativeAudioFrame } from "@utopia/capabilities/audio3d";
import { dot, len, norm, rotate, sub, type Pose, type Vec3 } from "./math";

export type AudioSource = { id: string; asset: string; position: Vec3; distance: number; gain: number; /** -1 hard left … 1 hard right */ pan: number; loop: boolean; spatial: boolean };
const audible = (e: Entity): e is Entity & { asset: string } => e.kind === "audio" && !!e.asset && e.visible !== false;

/** What each sound source should do for a listener now: its distance, level (inverse-distance falloff, 0 past `maxDistance`) and left/right pan. */
export function audioSources(doc: SceneDoc, listener: Pose, poses: Poses = worldPoses(doc)): AudioSource[] {
  const right = rotate(listener.rotation, [1, 0, 0]);
  return doc.entities.filter(audible).map((e) => {
    const c = e.components?.audio ?? {}, spatial = c.spatial !== false, p = poses[e.id].position, off = sub(p, listener.position), d = len(off);
    const ref = c.refDistance ?? 1, max = c.maxDistance ?? 20, roll = c.rolloff ?? 1, vol = c.volume ?? 1;
    const gain = !spatial ? vol : d > max ? 0 : vol * (ref / (ref + roll * (Math.max(d, ref) - ref)));
    return { id: e.id, asset: e.asset, position: p, distance: d, gain, pan: spatial && d > 1e-6 ? Math.max(-1, Math.min(1, dot(norm(off), right))) : 0, loop: c.loop === true, spatial };
  });
}

/** One frame for a native player: the listener and every source's pan, gain and position (schema: packages/capabilities/audio3d). Same numbers as `audioSources`, so native and web sound alike. */
export function nativeAudioFrame(doc: SceneDoc, listener: Pose, poses: Poses = worldPoses(doc)): NativeAudioFrame {
  return { v: 1, listener: { position: listener.position, forward: rotate(listener.rotation, [0, 0, -1]), up: rotate(listener.rotation, [0, 1, 0]) },
    voices: audioSources(doc, listener, poses).map((s) => ({ id: s.id, asset: s.asset, loop: s.loop, spatial: s.spatial, gain: s.gain, pan: s.pan, position: s.position })) };
}

// The slice of WebAudio the web viewer uses, so it runs on a real AudioContext and on a test double alike.
export type AudioLike = {
  createPanner(): { positionX: { value: number }; positionY: { value: number }; positionZ: { value: number }; refDistance: number; maxDistance: number; rolloffFactor: number; distanceModel: string; panningModel: string; connect(to: unknown): void; disconnect(): void };
  createGain(): { gain: { value: number }; connect(to: unknown): void };
  createBufferSource(): { buffer: unknown; loop: boolean; connect(to: unknown): void; start(): void; stop(): void };
  destination: unknown;
  listener: { positionX: { value: number }; positionY: { value: number }; positionZ: { value: number }; forwardX: { value: number }; forwardY: { value: number }; forwardZ: { value: number }; upX: { value: number }; upY: { value: number }; upZ: { value: number } };
};
/** The web viewer for sound: a panner per source, fed decoded `buffers` by asset id. `update(listener, poses)` moves the listener and every source; `stop()` ends them. */
export function spatialAudio(ctx: AudioLike, doc: SceneDoc, buffers: Record<string, unknown>) {
  const live = new Map<string, { p: ReturnType<AudioLike["createPanner"]>; src: ReturnType<AudioLike["createBufferSource"]> }>();
  for (const e of doc.entities.filter(audible)) {
    const c = e.components?.audio ?? {}, buffer = buffers[e.asset];
    if (!buffer) continue;
    const src = ctx.createBufferSource(), g = ctx.createGain(), p = ctx.createPanner();
    src.buffer = buffer; src.loop = c.loop === true; g.gain.value = c.volume ?? 1;
    Object.assign(p, { refDistance: c.refDistance ?? 1, maxDistance: c.maxDistance ?? 20, rolloffFactor: c.rolloff ?? 1, distanceModel: "inverse", panningModel: "HRTF" });
    src.connect(g); g.connect(c.spatial === false ? ctx.destination : p); if (c.spatial !== false) p.connect(ctx.destination);
    src.start(); live.set(e.id, { p, src });
  }
  return {
    ids: [...live.keys()],
    update(listener: Pose, poses: Poses = worldPoses(doc)) {
      const f = rotate(listener.rotation, [0, 0, -1]), u = rotate(listener.rotation, [0, 1, 0]), l = ctx.listener;
      [l.positionX.value, l.positionY.value, l.positionZ.value] = listener.position; [l.forwardX.value, l.forwardY.value, l.forwardZ.value] = f; [l.upX.value, l.upY.value, l.upZ.value] = u;
      for (const [id, { p }] of live) [p.positionX.value, p.positionY.value, p.positionZ.value] = poses[id]?.position ?? [p.positionX.value, p.positionY.value, p.positionZ.value];
    },
    stop() { for (const { p, src } of live.values()) { src.stop(); p.disconnect(); } live.clear(); },
  };
}

/** Bodies for a viewer that has a physics engine (scene `environment.physics` on): what moves, what is solid, in world space. Nothing is simulated here. */
export function physicsHints(doc: SceneDoc, poses: Poses = worldPoses(doc)) {
  if (!doc.environment?.physics) return [];
  return doc.entities.filter((e) => e.components?.physics).map((e) => {
    const c = e.components!.physics!;
    return { id: e.id, body: c.body, shape: c.shape ?? (e.shape === "sphere" ? "sphere" : "box"), mass: c.body === "dynamic" ? c.mass ?? 1 : 0, restitution: c.restitution ?? 0.3, friction: c.friction ?? 0.5, position: poses[e.id].position, rotation: poses[e.id].rotation, scale: poses[e.id].scale };
  });
}
