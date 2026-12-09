// Phones: tools run in a hidden DOM component (host.dom.tsx), never in Hermes. The WebView mounts the first time a tool runs
// (or when warm() is called); jobs wait until it is ready, and are sent again if the OS kills and reloads it.
import { useEffect, useReducer, useRef } from "react";
import { View } from "react-native";
import type { DOMImperativeFactory } from "expo/dom";
import { b64, unb64, type FileIO, type Shown } from "../../src/utopia/toolhost";
import Engine, { type Job, type Reply } from "./host.dom";

const waiting = new Map<number, { job: Job; io: FileIO; ok: (r: Reply) => void }>(), wake = new Set<() => void>();
let next = 1, wanted = false, handle: DOMImperativeFactory | null = null, asked = 0, readyAt = 0;

/** Starts the WebView ahead of the first tool (e.g. when a tool app opens). */
export const warm = () => { if (!wanted) { wanted = true; asked = performance.now(); wake.forEach((f) => f()); } };
export function runInHost(tool: string, form: Record<string, unknown>, io: FileIO): Promise<Shown> {
  const job = { id: next++, tool, form };
  const p = new Promise<Reply>((ok) => waiting.set(job.id, { job, io, ok }));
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
        ref={ref}
        dom={{ style: { width: 1, height: 1 }, scrollEnabled: false }}
        ready={async () => { readyAt ||= performance.now(); handle = ref.current; for (const w of waiting.values()) handle!.run(w.job as never); }} // a reload (WebView killed) lands here too
        done={async (id, r) => { waiting.get(id)?.ok(r); waiting.delete(id); }}
        read={async (id, uri) => b64(await waiting.get(id)!.io.read(uri))}
        write={async (id, name, mime, data) => waiting.get(id)!.io.write({ name, mime, data: unb64(data) })}
      />
    </View>
  );
}

// Device check (scripts/devices, EXPO_PUBLIC_TOOLS_SELFTEST=1 builds only): WebView start, first and warm call times, then every
// tool's own tests in the WebView; the result goes to Documents/tools-selftest.json and the log.
if (process.env.EXPO_PUBLIC_TOOLS_SELFTEST) setTimeout(async () => {
  const io: FileIO = { read: async () => new Uint8Array(), write: async (f) => `mem:${f.name}` }, now = () => performance.now();
  const t0 = now(), first = await runInHost("text.uppercase", { text: "hi" }, io).then((r) => r.text), t1 = now();
  for (let i = 0; i < 20; i++) await runInHost("text.uppercase", { text: "hi" }, io);
  const warmMs = (now() - t1) / 20, self = JSON.parse((await runInHost("$selftest", { budget: 900e3 }, io)).text);
  const out = JSON.stringify({ start: readyAt - asked, firstCall: t1 - t0, first, warmMs, tools: self.tools, cases: self.cases, pass: self.pass, fail: self.fail, ms: self.ms, hash: self.hash });
  console.log(`tools-selftest ${out.slice(0, 2000)}`);
  const { File, Paths } = await import("expo-file-system");
  new File(Paths.document, "tools-selftest.json").write(out);
}, 3000);
