import { PixelRatio } from "react-native";
import { Canvas, useCanvasRef } from "react-native-webgpu";
import { useEngine, type Scene3DProps } from "./scene3dEngine";

/** Phones: three.js on react-native-webgpu (Metal on iOS, Vulkan on Android). */
export default function Scene3D(props: Scene3DProps) {
  const ref = useCanvasRef(), { width, height } = props.scene;
  useEngine(props, async () => {
    const device = await (await navigator.gpu.requestAdapter())?.requestDevice();
    const context = ref.current?.getContext("webgpu");
    return device && context ? { canvas: context.canvas, context, device, present: () => context.present(), pixelRatio: PixelRatio.get() } : undefined;
  });
  return <Canvas ref={ref} style={{ width, height }} />;
}
