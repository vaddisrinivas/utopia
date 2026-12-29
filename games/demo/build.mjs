// The demo is plain files kept here; only its copy of the bridge a game includes is made (npm run games).
import { copyFileSync } from "node:fs";

copyFileSync(new URL("../../src/games/utopia-game.js", import.meta.url), new URL("files/utopia-game.js", import.meta.url));
