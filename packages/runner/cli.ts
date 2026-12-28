// The `utopia` command (scripts/utopia.mts): a headless member of your shared apps, for a bot or a script on a Pi.
// It joins one app at a time through that app's share link, so it only ever holds that app's own code: never your sync code,
// never the rest of your library. The owner admits it (viewer by default) and makes it an editor in the app's Share screen;
// its writes are signed with its own member key, so the other devices accept them only while it is an editor, and removing it ends it.
// Every write goes through the same library.save and share round a phone uses, so merges, conflicts and history are the phone's.
import { bytesToHex, randomBytes } from "@noble/ciphers/utils.js";
import type { Json, JsonObject } from "@utopia/a2ui/types";
import { UserError } from "@utopia/util/say";

/** The part of the device library (packages/device/device.ts) the command uses. Tests pass the real one. */
export type Lib = {
  join(text: string, name?: string): Promise<{ app: string; role: string }>;
  shares(): Record<string, { role: string; relay: string }>;
  shareOf(id: string): { role: string } | null;
  syncShared(id: string, leave?: boolean): Promise<boolean>;
  data(id: string): JsonObject | undefined;
  save(id: string, data: JsonObject): boolean | void; // false: the device refused the write
  get(id: string): { name?: string } | null;
};

export const USAGE = `utopia: a headless member of your shared Utopia apps

  utopia join '<share link>' [--name Helper] join one shared app (the owner then makes this bot an editor)
  utopia apps                                the apps this bot shares, with its role
  utopia sync [app]                          one round with the relay for one app or all
  utopia list <app> [key]                    the app's data, or one list in it (JSON)
  utopia add <app> <key> '<json object>'     add an item to a list (an id is made if it has none)
  utopia leave <app>                         ask the owner to take this bot out

Settings (environment): UTOPIA_STORE (data file), UTOPIA_SECRETS (share codes, 0600). Output is JSON, one line.`;

export class Refused extends Error {}
const need = <T>(v: T | undefined | null, msg: string): T => {
  if (v == null || v === "") throw new Refused(msg);
  return v;
};
const shared = (lib: Lib, app: string) => need(lib.shareOf(app), `${app} isn't shared with this bot. Ask its owner for the share link, then: utopia join '<link>'`);

const added = (saved: boolean | void, app: string) => {
  if (saved === false) throw new UserError("Nothing was added: this device couldn't save {app}", { app });
};

const untold = (told: boolean) => (told ? {} : { note: "The owner wasn't told: they may still see this bot as a member" });

/** Runs one command; resolves to what to print. Refused: a request this bot may not make (exit 2). Other errors: it failed (exit 1). */
export async function run(lib: Lib, argv: string[]): Promise<unknown> {
  const [cmd, ...rest] = argv, flag = (n: string) => { const i = rest.indexOf(`--${n}`); return i >= 0 ? rest.splice(i, 2)[1] : undefined; };
  switch (cmd) {
    case "join": {
      const name = flag("name"), c = await lib.join(need(rest[0], "join needs the share link"), name);
      return { joined: c.app, role: c.role, next: c.role === "viewer" ? "Ask the owner to make this bot an editor in the app's Share screen" : undefined };
    }
    case "apps":
      return Object.entries(lib.shares()).map(([app, c]) => ({ app, name: lib.get(app)?.name ?? app, role: c.role }));
    case "sync": {
      const ids = rest[0] ? [rest[0]] : Object.keys(lib.shares());
      const out: Record<string, boolean | string> = {};
      for (const id of ids) {
        shared(lib, id);
        out[id] = await lib.syncShared(id).catch((e: Error) => `not synced: ${e.message}`);
      }
      return out;
    }
    case "list": {
      const app = need(rest[0], "list needs an app id");
      shared(lib, app);
      await lib.syncShared(app).catch(() => undefined); // offline: what this bot last saw
      const data = lib.data(app) ?? {};
      return rest[1] ? need(data[rest[1]], `${app} has no "${rest[1]}"`) : data;
    }
    case "add": {
      const [app, key, json] = [need(rest[0], "add needs an app id"), need(rest[1], "add needs a list name"), need(rest[2], "add needs a JSON object")];
      shared(lib, app);
      await lib.syncShared(app).catch(() => undefined); // the newest data first, when the relay answers
      const role = lib.shareOf(app)?.role;
      if (role !== "editor" && role !== "owner") throw new Refused(`This bot is a ${role ?? "former member"} of ${app}: its owner can make it an editor in the app's Share screen`);
      let item: unknown;
      try { item = JSON.parse(json); } catch { throw new Refused("The item isn't JSON"); }
      if (!item || typeof item !== "object" || Array.isArray(item)) throw new Refused("The item must be a JSON object");
      const data: JsonObject = lib.data(app) ?? {}, list: Json | undefined = data[key];
      if (!Array.isArray(list)) {
        const lists = Object.keys(data).filter((k) => Array.isArray(data[k]));
        throw new Refused(`${app} has no list "${key}"${lists.length ? `. Its lists: ${lists.join(", ")}` : ""}`);
      }
      const it = { ...(item as JsonObject) };
      if (it.id == null) it.id = bytesToHex(randomBytes(6));
      if (list.some((x) => x && typeof x === "object" && (x as JsonObject).id === it.id)) throw new Refused(`${app}/${key} already has an item with id ${String(it.id)}`);
      added(lib.save(app, { ...data, [key]: [...list, it] }), app);
      const sent = await lib.syncShared(app).catch(() => false);
      return { added: it.id, app, key, synced: sent, ...(sent ? {} : { note: "Saved here; it goes out on the next sync" }) };
    }
    case "leave": {
      const app = need(rest[0], "leave needs an app id");
      shared(lib, app);
      return { left: app, ...untold(await lib.syncShared(app, true)) };
    }
    default:
      throw new Refused(USAGE);
  }
}
