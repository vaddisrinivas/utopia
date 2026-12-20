// Runs a top-level script (scripts/*.mts) in this process with the given argv instead of spawning `npx tsx` (a cold start of 1-3 s):
// returns its exit code (process.exit is trapped) and stdout.
import { vi } from "vitest";

export async function runScript(path: string, args: string[]): Promise<{ code: number; out: string }> {
  const argv = process.argv, out: string[] = [];
  process.argv = [argv[0], path, ...args];
  const log = vi.spyOn(console, "log").mockImplementation((...a) => void out.push(a.join(" ")));
  const err = vi.spyOn(console, "error").mockImplementation((...a) => void out.push(a.join(" ")));
  const exit = vi.spyOn(process, "exit").mockImplementation(((c?: number) => { throw Object.assign(new Error("exit"), { exitCode: c ?? 0 }); }) as never);
  try {
    await import(/* @vite-ignore */ `${process.cwd()}/${path}`);
    return { code: 0, out: out.join("\n") };
  } catch (e) {
    if ((e as { exitCode?: number }).exitCode === undefined) throw e;
    return { code: (e as { exitCode: number }).exitCode, out: out.join("\n") };
  } finally { process.argv = argv; log.mockRestore(); err.mockRestore(); exit.mockRestore(); }
}
