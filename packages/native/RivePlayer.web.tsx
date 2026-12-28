import { Asset } from "expo-asset";
import { useEffect, useRef } from "react";
import type { RiveProps } from "./RivePlayer";

type Rive = import("@rive-app/canvas").Rive;
const give = (r: Rive, machine: string, inputs: RiveProps["inputs"]) => {
  for (const i of r.stateMachineInputs(machine) ?? []) {
    const v = inputs[i.name];
    if (typeof v === "boolean" || typeof v === "number") i.value = v;
  }
};

/** Web: @rive-app/canvas, loaded on first use, with its wasm from the build (not a CDN). */
export default function RivePlayer({ url, machine, inputs, size, still, onEvent, onError }: RiveProps) {
  const box = useRef<HTMLCanvasElement>(null), rive = useRef<Rive | null>(null), latest = useRef(inputs);
  useEffect(() => {
    let gone = false;
    import("@rive-app/canvas").then(({ Rive, EventType, RuntimeLoader }) => {
      RuntimeLoader.setWasmUrl(Asset.fromModule(require("@rive-app/canvas/rive.wasm")).uri);
      if (gone || !box.current) return;
      const r = (rive.current = new Rive({ src: url, canvas: box.current, stateMachine: machine, autoplay: !still, onLoadError: () => onError("The animation didn't load") }));
      r.on(EventType.RiveEvent, (e) => { const d = e.data as { name: string; properties?: Record<string, unknown> }; onEvent(d.name, d.properties ?? {}); });
      r.on(EventType.Load, () => { r.resizeDrawingSurfaceToCanvas(); if (machine) give(r, machine, latest.current); });
    }).catch(() => onError("Rive animations aren't available here"));
    return () => { gone = true; rive.current?.cleanup(); rive.current = null; };
  }, [url, machine, still]);
  useEffect(() => {
    latest.current = inputs;
    if (rive.current && machine) give(rive.current, machine, inputs);
  }, [machine, inputs]);
  return <canvas ref={box} width={size[0] * 2} height={size[1] * 2} style={{ width: size[0], height: size[1] }} />;
}
