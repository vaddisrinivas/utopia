import { useRef } from "react";
import { useEngine, type Scene3DProps } from "./scene3dEngine";

export { createEngine } from "./scene3dEngine"; // for thumb3d.web.ts, which loads this module so the engine is in one chunk

/** Web: three's WebGPURenderer on a canvas; it falls back to WebGL2 by itself where WebGPU is missing. */
export default function Scene3D(props: Scene3DProps) {
  const ref = useRef<HTMLCanvasElement>(null), { width, height } = props.scene;
  useEngine(props, async () => (ref.current ? { canvas: ref.current, pixelRatio: Math.min(globalThis.devicePixelRatio || 1, 2) } : undefined));
  return <canvas ref={ref} style={{ width, height, touchAction: "none" }} />;
}
