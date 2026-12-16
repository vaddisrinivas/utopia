// The shell's real JS host for the `script` op (packages/tools/register.ts registers this same runJs): the sandboxed interpreter, not a stand-in.
import { registerTools } from "../packages/ai/toolhost";
registerTools({ apps: () => [], group: () => undefined, run: () => null, info: () => [], js: async (code, globals, busy, limit) => (await import("../packages/tools/chef-g-p-jsrun")).runJs(code, { globals, busy, maxMs: 20_000, ...limit }) });
