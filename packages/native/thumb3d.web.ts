// Model thumbnails on the web (Thumb3D): one hidden canvas draws each scene once, in turn, and hands back a picture, so a list of 3D items holds no live canvas per row.
// Pictures are kept in memory by scene (there is no file cache for generated pictures); the canvas goes away a few seconds after the last one.
import type { Scene } from "@utopia/blocks/scene3d";
import type { Engine } from "./scene3dEngine";

// Through Scene3D, so the engine (three.js) stays in the one lazy chunk both share, not in the shared start-up chunk.
const createEngine: typeof import("./scene3dEngine").createEngine = (...a) => import("./Scene3D.web").then((m) => m.createEngine(...a));

const done = new Map<string, string>(), KEEP = 100;
let queue: Promise<unknown> = Promise.resolve(), shared: Promise<Engine> | undefined, idle: ReturnType<typeof setTimeout> | undefined, problem = "";

/** The picture (a PNG data URL) of `scene`, drawn once; the same `key` is answered from memory. Rejects where 3D can't run or a model fails. */
export const thumb = (key: string, scene: Scene): Promise<string> => {
  const hit = done.get(key);
  if (hit) return Promise.resolve(hit);
  const job = queue.then(async () => {
    clearTimeout(idle);
    const engine = await (shared ??= createEngine({ canvas: document.createElement("canvas"), pixelRatio: 2, snapshot: true }, (m) => void (problem = m)).then((e) => ((e.still = true), e), (e) => { shared = undefined; throw e; })); // the next one tries again
    problem = "";
    try {
      engine.set(scene);
      const url = await engine.snapshot();
      if (problem) { engine.dispose(); shared = undefined; throw new Error(problem); } // error-ok: never shown, the caller draws its placeholder; a picture without its model isn't kept, nor the engine that holds the half scene
      if (done.size >= KEEP) done.delete(done.keys().next().value!);
      done.set(key, url);
      return url;
    } finally {
      idle = setTimeout(() => { void shared?.then((e) => e.dispose()); shared = undefined; }, 4000);
    }
  });
  queue = job.catch(() => undefined);
  return job;
};
