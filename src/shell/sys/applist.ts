import { system } from "../capabilities";
import "./collection";
import "./shared";
import { lazyApp } from "./kit";
const app = lazyApp("applist");

/** Settings › Apps (ADR 0029): every installed app as one compact row; open one for its settings, or select several to remove or clear. All of it is `library` and the app's own JSON. */
export const applist = system("applist", app);
