// The built-in tools plug into Utopia here (src/utopia/toolhost.ts). Importing this file is all it takes; leave it out and Utopia has no tools.
// Only the list (names and inputs, list.json) loads with the app; a tool's code loads the first time one runs (on the web, its own download).
import { registerTools } from "../../src/utopia/toolhost";
import { toolApps } from "./app";
import list from "./list.json";
import { runTool } from "./run";

const shelf = new Map(toolApps().map((a, i) => { const g = list[i].group; return [a.utopia.id, g === "pdf" ? "PDF" : g[0].toUpperCase() + g.slice(1)]; }));
registerTools({
  apps: toolApps,
  group: (id) => shelf.get(id),
  run: (id, form, io) => (list.some((t) => t.id === id) ? import("./index").then(({ TOOLS }) => runTool(TOOLS.get(id)!, form, io)) : null),
});
