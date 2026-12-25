// The shell's real host for the `script` op and the `run` tool (packages/tools/register.ts registers this same two): the QuickJS sandbox, not a stand-in.
import { registerTools } from "@utopia/runtime/toolhost";
registerTools({ apps: () => [], group: () => undefined, run: () => null, info: () => [], script: async (body, args, maxMs) => (await import("@utopia/runtime/wasm/script")).runScript(body, args, maxMs), js: async (code, globals) => (await import("@utopia/runtime/wasm/program")).runProgram(code, globals) });
