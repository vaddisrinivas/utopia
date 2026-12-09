"use dom";
// Phones run the tools here, in a hidden WebView (docs/design/tools-glue.md), so any npm or WebAssembly library works.
// Jobs come in through an imperative handle (JSON); results and the file reads/writes a tool asks for go out through async function props.
import { useDOMImperativeHandle, type DOMImperativeFactory, type DOMProps } from "expo/dom";
import { useEffect, type Ref } from "react";
import { b64, unb64, type Shown } from "../../src/utopia/toolhost";

export type Job = { id: number; tool: string; form: Record<string, unknown> };
export type Reply = { shown?: Shown; error?: string; ms: number };
type Props = {
  ref?: Ref<DOMImperativeFactory>;
  dom?: DOMProps;
  ready: () => Promise<void>;
  done: (id: number, r: Reply) => Promise<void>;
  read: (id: number, uri: string) => Promise<string>;
  write: (id: number, name: string, mime: string, data: string) => Promise<string>;
};

export default function ToolEngine({ ref, ready, done, read, write }: Props) {
  useDOMImperativeHandle(ref as Ref<DOMImperativeFactory>, () => ({ run: (j) => void exec(j as unknown as Job, read, write).then((r) => done((j as unknown as Job).id, r)) }), []);
  useEffect(() => void ready(), []); // eslint-disable-line react-hooks/exhaustive-deps -- after the handle registers
  return null;
}

async function exec(j: Job, read: Props["read"], write: Props["write"]): Promise<Reply> {
  const t0 = performance.now();
  try {
    const [{ TOOLS }, { runTool }] = await Promise.all([import("./index"), import("./run")]);
    if (j.tool === "$selftest") { const { selfTest } = await import("./selftest"); return { shown: { ok: true, files: [], text: JSON.stringify(await selfTest(TOOLS.values(), Number(j.form.budget) || 300e3)) }, ms: performance.now() - t0 }; }
    const t = TOOLS.get(j.tool);
    if (!t) throw new Error(`No tool ${j.tool}`);
    const shown = await runTool(t, j.form, { read: async (uri) => unb64(await read(j.id, uri)), write: (f) => write(j.id, f.name, f.mime, b64(f.data)) });
    return { shown, ms: performance.now() - t0 };
  } catch (e) {
    return { error: (e as Error)?.message ?? String(e), ms: performance.now() - t0 };
  }
}
