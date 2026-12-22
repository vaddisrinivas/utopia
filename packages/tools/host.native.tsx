// Phones: tools run in a hidden DOM component (host.dom.tsx), never in Hermes. The WebView mounts the first time a tool runs
// (or when warm() is called); jobs wait until it is ready, and are sent again if the OS kills and reloads it.
import { useEffect, useReducer, useRef } from "react";
import { View } from "react-native";
import type { DOMImperativeFactory } from "expo/dom";
import { type FileIO, type Shown } from "@utopia/runtime/toolhost";
import { b64, unb64 } from "@utopia/util/bytes";
import Engine, { type Job, type Reply } from "./host.dom";

const waiting = new Map<number, { job: Job; io: FileIO; ok: (r: Reply) => void }>(), wake = new Set<() => void>();
let next = 1, wanted = false, handle: DOMImperativeFactory | null = null, epoch = 0;

/** Starts the WebView ahead of the first tool (e.g. when a tool app opens). */
export const warm = () => { if (!wanted) { wanted = true; wake.forEach((f) => f()); } };
export function runInHost(tool: string, form: Record<string, unknown>, io: FileIO, stop?: AbortSignal): Promise<Shown> {
  const job = { id: next++, tool, form };
  const p = new Promise<Reply>((ok) => {
    waiting.set(job.id, { job, io, ok });
    // A stopped tool can't be interrupted inside the WebView, so the WebView is dropped and started afresh; other waiting jobs go again when it is ready.
    stop?.addEventListener("abort", () => { if (!waiting.delete(job.id)) return; handle = null, epoch++, wake.forEach((f) => f()); ok({ error: "stopped", ms: 0 }); });
  });
  if (handle) handle.run(job as never);
  warm();
  return p.then((r) => (r.error !== undefined ? Promise.reject(new Error(r.error)) : r.shown!));
}

/** Mounted once at the root; renders nothing until a tool runs. */
export function ToolHostView() {
  const [, bump] = useReducer((n: number) => n + 1, 0), ref = useRef<DOMImperativeFactory>(null);
  useEffect(() => (wake.add(bump), () => void wake.delete(bump)), []);
  if (!wanted) return null;
  return (
    <View pointerEvents="none" style={{ position: "absolute", width: 1, height: 1, opacity: 0, left: 0, top: 0 }}>
      <Engine
        key={epoch}
        ref={ref}
        dom={{ style: { width: 1, height: 1 }, scrollEnabled: false }}
        ready={async () => { handle = ref.current; for (const w of waiting.values()) handle!.run(w.job as never); }} // a reload (WebView killed) lands here too
        done={async (id, r) => { waiting.get(id)?.ok(r); waiting.delete(id); }}
        read={async (id, uri) => b64(await waiting.get(id)!.io.read(uri))}
        write={async (id, name, mime, data) => waiting.get(id)!.io.write({ name, mime, data: unb64(data) })}
      />
    </View>
  );
}

