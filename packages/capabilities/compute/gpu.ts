// GPU compute capability (ADR 0065): map a function over numbers on the GPU where one exists, else on the CPU, with the same answer.
export type Gpu = { map(op: Op, data: Float32Array): Promise<Float32Array> } | undefined;
/** Elementwise ops the GPU path supports (a fixed list: no code from outside runs on the device). */
export const OPS = { double: (x: number) => x * 2, square: (x: number) => x * x, negate: (x: number) => -x, abs: Math.abs, sqrt: Math.sqrt } as const;
export type Op = keyof typeof OPS;

export async function gpuMap(op: Op, data: Float32Array, gpu?: Gpu): Promise<{ out: Float32Array; on: "gpu" | "cpu" }> {
  if (!Object.hasOwn(OPS, op)) throw new Error(`no op ${op}`);
  if (gpu) { try { return { out: await gpu.map(op, data), on: "gpu" }; } catch { /* lost device or unsupported: fall through to the CPU */ } }
  const f = OPS[op], out = new Float32Array(data.length);
  for (let i = 0; i < data.length; i++) out[i] = f(data[i]);
  return { out, on: "cpu" };
}
