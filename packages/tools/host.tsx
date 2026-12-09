// The web (and the Mac app, which wraps it) runs tools in its own JS engine, WebAssembly included: no WebView. Phones: host.native.tsx.
import type { FileIO } from "../../src/utopia/toolhost";

export const warm = () => {};
export const runInHost = (id: string, form: Record<string, unknown>, io: FileIO) => Promise.all([import("./index"), import("./run")]).then(([{ TOOLS }, { runTool }]) => runTool(TOOLS.get(id)!, form, io));
export const ToolHostView = () => null;
