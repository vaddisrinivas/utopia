// The built-in tools plug into Utopia here (packages/runtime/toolhost.ts). Importing this file is all it takes; leave it out and Utopia has no tools.
// Only the list (names and inputs, list.json) loads with the app. Tool code loads the first time one runs: on phones inside a hidden WebView (host.native.tsx), on the web and the Mac directly.
import "./nojit"; // first: on the web, zod must not probe eval before its first parse (ADR 0048)
import { registerTools } from "@utopia/runtime/toolhost";
import { toolApps } from "./app";
import list from "./list.json";
import { runInHost, ToolHostView } from "./host";
import { watchTools } from "@utopia/native/toolUses";
import { tell } from "@utopia/util/changes";

const shelf = new Map(toolApps().map((a, i) => { const g = list[i].group; return [a.utopia.id, g === "pdf" ? "PDF" : g[0].toUpperCase() + g.slice(1)]; }));
registerTools({
  apps: toolApps,
  group: (id) => shelf.get(id),
  run: (id, form, io, stop) => (list.some((t) => t.id === id) ? runInHost(id, form, io, stop) : null),
  info: () => list,
  js: async (code, globals) => (await import("@utopia/runtime/wasm/program")).runProgram(code, globals),
  script: async (body, args, maxMs) => (await import("@utopia/runtime/wasm/script")).runScript(body, args, maxMs), // app code: QuickJS, never the interpreter above
  view: ToolHostView,
});
watchTools(); // an app that lists tools in `uses` fetches them on install; removing it frees them (uses.ts)
setTimeout(tell); // registered late (own chunk): redraw so the sidebar and Discover show the tools
