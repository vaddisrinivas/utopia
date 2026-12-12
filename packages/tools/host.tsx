// The web (and the Mac app, which wraps it) runs tools in its own JS engine, WebAssembly included: no WebView. Phones: host.native.tsx.
// The tool code is fetched on first use, from its family's signed script (src/utopia/toolload.ts).
import type { FileIO } from "../../src/utopia/toolhost";
import { runRemote } from "../../src/utopia/toolload";

export const warm = () => {};
export const runInHost = (id: string, form: Record<string, unknown>, io: FileIO) => runRemote(id, form, io)!;
export const ToolHostView = () => null;
