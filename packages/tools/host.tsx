// The web (and the Mac app, which wraps it) runs a tool's signed script in a Worker, WebAssembly included: no WebView. A tool that hangs is stopped by
// terminating the Worker (packages/runtime/toolhost.ts holds the clock). Phones: host.native.tsx.
// The page checks the family's script (packages/runtime/toolload.ts); the Worker loads that same URL. Where no Worker starts (a test, an old engine) the tool runs on this thread.
import type { FileIO, Shown } from "@utopia/runtime/toolhost";
import { checkFamily, familyOf, runRemote } from "@utopia/runtime/toolload";

export const warm = () => {};
let idle: Worker | null = null, next = 1;
const spawn = () => new Worker(new URL("./host.worker.ts", import.meta.url));

export async function runInHost(tool: string, form: Record<string, unknown>, io: FileIO, stop?: AbortSignal): Promise<Shown> {
  const fam = familyOf(tool);
  if (typeof Worker === "undefined" || !fam) return runRemote(tool, form, io)!;
  const { url } = await checkFamily(fam);
  if (stop?.aborted) throw new Error("stopped");
  const w = idle ?? spawn(), id = next++;
  idle = null;
  return new Promise<Shown>((ok, no) => {
    const end = () => (w.removeEventListener("message", on), w.removeEventListener("error", fail), stop?.removeEventListener("abort", kill));
    const kill = () => (end(), w.terminate(), no(new Error("stopped"))); // never reused
    const fail = () => (end(), w.terminate(), runRemote(tool, form, io)!.then(ok, no)); // the Worker itself didn't start: run here instead
    const on = async ({ data: d }: MessageEvent) => {
      const answer = (p: Promise<unknown>) => void p.then((value) => w.postMessage({ rid: d.rid, value }), (e: Error) => w.postMessage({ rid: d.rid, error: e.message }));
      if (d.read !== undefined) return answer(io.read(d.read));
      if (d.write !== undefined) return answer(io.write(d.write));
      if (d.id !== id) return;
      end();
      if (d.boot) return void w.terminate(), runRemote(tool, form, io)!.then(ok, no); // the script wouldn't load in a Worker: run here instead
      idle ? w.terminate() : (idle = w);
      d.error !== undefined ? no(new Error(d.error)) : ok(d.shown);
    };
    w.addEventListener("message", on), w.addEventListener("error", fail), stop?.addEventListener("abort", kill), w.postMessage({ id, tool, form, fam, url });
  });
}
export const ToolHostView = () => null;
