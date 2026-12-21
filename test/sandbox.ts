// The shell's real JS host for the `script` op (packages/tools/register.ts registers this same runJs): the sandboxed interpreter, not a stand-in.
import { registerTools } from "@utopia/runtime/toolhost";
registerTools({ apps: () => [], group: () => undefined, run: () => null, info: () => [], js: async (code, globals, busy, limit) => (await import("@utopia/tools/chef-g-p-jsrun")).runJs(code, { globals, busy, maxMs: 20_000, ...limit }) });
