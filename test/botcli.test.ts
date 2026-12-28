// The `utopia` command (packages/runner/cli.ts) end to end: a headless bot joins one shared app through a real local relay, and the
// owner's devices see what it adds. It never gets the owner's other apps; it writes only as an editor; offline writes wait, never vanish;
// a clash with the owner's edit keeps both; a removed bot is out.
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Json } from "@utopia/a2ui/types";
import { parsePackage } from "@utopia/runtime/package";
import { shareText } from "@utopia/runtime/session/shared";
import { Refused, run } from "@utopia/runner/cli";

vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), Platform: { OS: "web" }, Alert: {}, AppState: {}, Linking: {}, Share: {} }));
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));
vi.mock("@utopia/net/secrets", () => ({ secret: (n: string) => globalThis.localStorage.getItem(`utopia:${n}`) ?? "", setSecret: (n: string, v: string) => (v ? globalThis.localStorage.setItem(`utopia:${n}`, v) : globalThis.localStorage.removeItem(`utopia:${n}`)) }));
vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

const devices = { owner: new Map<string, string>(), bot: new Map<string, string>(), rogue: new Map<string, string>() };
let store = devices.owner;
const on = (d: keyof typeof devices) => (store = devices[d]);
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k), clear: () => store.clear(), key: (i: number) => [...store.keys()][i] ?? null, get length() { return store.size; } } });
const { library } = await import("@utopia/device/device");
const app = (f: string) => parsePackage(JSON.parse(readFileSync(`apps/${f}.utopia.json`, "utf8")));
const names = () => (library.data("habits")?.habits as { name: string }[]).map((h) => h.name).sort();
const bot = (...argv: string[]) => (on("bot"), run(library, argv));
const refused = (p: Promise<unknown>, msg: RegExp) => expect(p).rejects.toSatisfy((e: unknown) => e instanceof Refused && msg.test((e as Error).message));

let relay = "", server: { close(): void }, link = "";
beforeAll(async () => {
  process.env.RELAY_DIR = mkdtempSync(join(tmpdir(), "relay-bot-"));
  // @ts-expect-error tsx-only script path
  const { relay: r } = await import("../scripts/relay.mts");
  await new Promise<void>((ok) => r.listen(0, ok));
  relay = `http://127.0.0.1:${(r.address() as { port: number }).port}`;
  server = r;
  on("owner");
  library.install(app("habits"));
  library.install(app("notes"));
  library.save("habits", { habits: [{ id: "1", name: "Run" }] });
  library.save("notes", { pages: [{ id: "p", title: "private" }] });
  link = shareText(await library.share("habits", relay));
});
afterAll(() => server.close());

const admit = async (role: "editor" | "viewer") => {
  on("owner");
  await library.syncShared("habits");
  const who = Object.keys(library.shareAsks("habits"))[0] ?? Object.keys(library.sharedBase("habits").members!).find((m) => m !== library.shareOf("habits")!.me)!;
  await library.admit("habits", who, role);
};

describe("utopia, the headless bot command", () => {
  it("joins one app as a viewer, and can't write until the owner makes it an editor", async () => {
    expect(await bot("join", link, "--name", "Helper")).toMatchObject({ joined: "habits", role: "viewer" });
    expect(library.ids()).toEqual(["habits"]); // the owner's Notes never reach the bot
    expect(await bot("apps")).toEqual([{ app: "habits", name: expect.any(String), role: "viewer" }]);
    expect(await bot("list", "habits", "habits")).toEqual([{ id: "1", name: "Run" }]);
    await refused(bot("add", "habits", "habits", '{"name":"Swim"}'), /viewer.*editor/);
    await admit("editor");
    expect(await bot("add", "habits", "habits", '{"name":"Swim"}')).toMatchObject({ app: "habits", key: "habits", synced: true });
    on("owner");
    await library.syncShared("habits");
    expect(names()).toEqual(["Run", "Swim"]);
  });

  it("refuses what it may not or can't do, in words", async () => {
    await refused(bot("add", "notes", "pages", "{}"), /isn't shared with this bot/);
    await refused(bot("add", "habits", "nope", "{}"), /no list "nope"\. Its lists: habits/);
    await refused(bot("add", "habits", "habits", "not json"), /isn't JSON/);
    await refused(bot("add", "habits", "habits", "[1]"), /JSON object/);
    await refused(bot("add", "habits", "habits", '{"id":"1","name":"again"}'), /already has an item with id 1/);
    const full = { ...library, save: () => false }; // the device refuses the write
    on("bot");
    await expect(run(full as never, ["add", "habits", "habits", '{"name":"Row"}'])).rejects.toThrow(/Nothing was added/);
    const ended = { ...library, save: () => true, syncShared: async () => false }; // the round ran, but the owner's side didn't take it
    expect(await run(ended as never, ["add", "habits", "habits", '{"name":"Row"}'])).toMatchObject({ synced: false });
    expect(await run(ended as never, ["leave", "habits"])).toMatchObject({ left: "habits", note: expect.stringContaining("wasn't told") });
    await refused(bot("frobnicate"), /utopia join/);
  });

  it("keeps a write made offline and sends it on the next sync", async () => {
    on("bot");
    const c = library.shareOf("habits")!;
    library.setShare("habits", { ...c, relay: "http://127.0.0.1:9" }); // nothing listens there
    expect(await bot("add", "habits", "habits", '{"name":"Yoga"}')).toMatchObject({ synced: false });
    on("bot");
    library.setShare("habits", { ...library.shareOf("habits")!, relay: c.relay });
    expect(await bot("sync", "habits")).toEqual({ habits: true });
    on("owner");
    await library.syncShared("habits");
    expect(names()).toEqual(["Run", "Swim", "Yoga"]);
  });

  it("loses nothing when the owner and the bot add at the same time", async () => {
    on("owner");
    library.save("habits", { ...library.data("habits")!, habits: [...(library.data("habits")!.habits as Json[]), { id: "o", name: "Stretch" }] });
    await bot("add", "habits", "habits", '{"name":"Walk"}'); // the bot syncs before and after; the owner hasn't sent Stretch yet
    on("owner");
    await library.syncShared("habits");
    await bot("sync");
    on("owner");
    expect(names()).toEqual(["Run", "Stretch", "Swim", "Walk", "Yoga"]);
    on("bot");
    expect(names()).toEqual(["Run", "Stretch", "Swim", "Walk", "Yoga"]);
  });

  it("a viewer that skips the command and writes anyway changes nothing on the owner's devices (writes are signed, roles checked)", async () => {
    on("rogue");
    await library.join(link, "Rogue");
    expect(library.shareOf("habits")!.role).toBe("viewer");
    const me = library.shareOf("habits")!.me;
    const forge = async (name: string, why: RegExp) => {
      on("rogue");
      const data = { ...library.data("habits")!, habits: [{ id: "x", name }] }; // drops everyone else's, too
      expect(() => library.save("habits", data)).toThrow(why); // the first door, in words
      store.set("utopia:data:habits", JSON.stringify(data)); // round that door, as a changed app would
      expect(names()).toEqual([name]);
      await Promise.allSettled([library.syncShared("habits")]); // sent or refused: what counts is what the owner has
      on("owner");
      await library.syncShared("habits");
      expect(names()).toEqual(["Run", "Stretch", "Swim", "Walk", "Yoga"]);
    };
    await forge("Forged", /Waiting for the owner to let you in/); // not let in yet
    await library.admit("habits", me, "viewer");
    on("rogue");
    await library.syncShared("habits");
    await forge("Forged again", /You can read .*, not change it/); // let in, to read only
  });

  it("is out once the owner removes it, and keeps its copy", async () => {
    on("owner");
    const botId = Object.entries(library.sharedBase("habits").members!).find(([, m]) => m.name === "Helper")![0];
    await library.removeMember("habits", [botId]);
    expect(await bot("sync", "habits")).toEqual({ habits: false });
    await refused(bot("add", "habits", "habits", '{"name":"Late"}'), /isn't shared with this bot/);
    on("bot");
    expect(names()).toContain("Walk");
  });
});
