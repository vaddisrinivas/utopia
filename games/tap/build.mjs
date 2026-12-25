// Builds the sealed Tap engine (games/shared/build.mjs): src/ + three.js + the game files in games/ -> one index.html.
// Usage: node games/tap/build.mjs
import { buildEngine } from "../shared/build.mjs";

await buildEngine(import.meta.url, "tap", { three: true, base: false });
