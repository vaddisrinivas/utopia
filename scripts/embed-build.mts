// ADR 0107: writes public/embed.html and public/embed.js (the frame an Embed page runs in) from packages/runtime/bridge.ts; build output, not tracked. Run by `npm run web` and `npm run build:editor`.
import { writeFileSync } from "node:fs";
import { embedFiles } from "../packages/runtime/bridge";

for (const [name, body] of Object.entries(embedFiles())) writeFileSync(`public/${name}`, body);
