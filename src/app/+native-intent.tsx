import "@utopia/native/storage"; // before the layout: which apps are here is read below
import { readJson } from "@utopia/util/store";
/** The Share menu opens Utopia with `utopia://dataUrl=utopiaShareKey`; land on home and let ShareRoot route it to /share. So does a link with a dot segment or an encoded separator: it climbs out of /app/. A link to an app that isn't here shows it in Discover: the app route would install it unasked. */
export const redirectSystemPath = ({ path, id = /^(?:https:\/\/[^/?#]+|[\w.+-]+:\/\/?)\/*app\/+([^/?#]+)/.exec(path)?.[1] }: { path: string; id?: string }) => (path.includes("dataUrl=") || /^[^?#]*(?:[\\/](?:\.|%2e){1,2}(?=[\\/?#]|$)|%2f|%5c)/i.test(path) ? "/" : id && !readJson<string[]>("utopia:apps", []).includes(id) ? `/discover?q=${id}` : path);
