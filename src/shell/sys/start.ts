import app from "../../../apps/system/start.utopia.json";
import { system } from "../capabilities";
import "./first";
import "./page";

/** Home: a system app on the capability registry (apps, folders, games, feed, sync.status, library.*), mounted by src/app/index.tsx. */
export const start = system("start", app);
