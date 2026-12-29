/**
 * The keys an app has of its own, `utopia:<name>:<app>`, one line each (ADR 0161). Removing, replacing and copying an app, Recently removed and
 * the web's storage read this table; test/app-keys.test.ts refuses a key that isn't here.
 * `big`: on the web it lives in IndexedDB (localStorage holds 5 MB); `rescue`: when a start without IndexedDB saved another version, both are kept.
 * `dies`: it goes with the app. `kept`: it waits in Recently removed as it was and comes back with the app.
 * `moves`: the app that replaces this one takes it over. `limits`: it narrows what the app may do, so it goes wherever the app's consent goes.
 */
type Key = { big?: true; rescue?: true; dies?: true; kept?: true; moves?: true; limits?: true };
export const APP_KEYS = {
  pkg: { big: true, rescue: true }, // the app file: remove() drops it first
  data: { big: true, rescue: true }, // only through the data door (device.ts)
  history: { big: true, rescue: true, dies: true, moves: true }, // Recently removed holds these three, consent, flows and the lock by name
  rowLock: { dies: true, kept: true, moves: true }, // a file that locked entries one by one was here: they stay locked under one that can't (runtime/shut.ts)
  grant: { dies: true },
  flows: { dies: true, moves: true },
  signer: { dies: true },
  from: { dies: true }, // the listing it was got from, with a hash of that file: any other file on the id came from elsewhere (device/sharing.ts)
  newer: { dies: true }, // a hash of the person's changed copy, noted when a newer built-in one was left out (row 427, device/shipped.ts): about that copy only, and found again at the next open
  had: { dies: true, kept: true }, // what it asked for when it was last allowed
  notnow: { dies: true, kept: true }, // of what an update asks for: answered with "Not now"
  opens: { dies: true, kept: true, moves: true },
  deny: { dies: true, kept: true, moves: true, limits: true }, // permissions switched off
  mapyes: { dies: true }, // its maps may load their pictures (src/shellui/maps.tsx)
  nolink: { dies: true, kept: true, moves: true, limits: true }, // links to other apps switched off
  resume: { dies: true, kept: true }, // the screen it was left on, and the note
  watchBase: { dies: true }, // without it the watch and the phone add up, and nothing reads as deleted
  watchClash: { dies: true }, // both values of what the watch and the phone changed at once, so that none is told twice: readable, and gone with the app or an erase
  clash: { dies: true }, // questions in an app of a managed workspace, both versions: on this device alone (device.ts)
  shareBase: {}, shareOut: {}, shareAsks: {}, shareHeard: {}, shareWas: {}, shareSeen: {}, shareTold: {}, shareEdits: {}, // end with the share (setShare)
  ahead: { dies: true, kept: true }, // the data version of a newer copy a sync brought and this Utopia refused, and whether for its signer: until the app here has it, it is only read (device.ts readOnly)
  runLinks: {}, // ends when a different file takes the id (forgetAllowed)
  publish: {}, notionExport: {}, // where it was published to: an address of the person's, not the app's
  gamefiles: { big: true }, gameok: {}, gamescores: {}, // a game's, by the game's id (src/games/store.ts)
  live: {}, maps: {}, packs: {}, track: {}, // end with the app by their feature's own forget (native/deviceRun.ts), which reads them first: `dies` would leave the files
} satisfies Record<string, Key>;
export type AppKey = keyof typeof APP_KEYS;
export const appKeys = (m: keyof Key) => (Object.keys(APP_KEYS) as AppKey[]).filter((k) => (APP_KEYS[k] as Key)[m]);

/**
 * What a `limits` key holds: the names switched off. Text that can't be read as that says everything is off ("*"), never nothing: the person switched
 * something off, and what is lost is only which. "!name" beside "*" is one they switched on again since.
 */
export const switchedOff = (raw: string | null | undefined): string[] => {
  if (raw == null) return [];
  try { const v = JSON.parse(raw) as unknown; if (Array.isArray(v) && v.every((x) => typeof x === "string")) return v; } catch { /* unreadable: below */ }
  return ["*"];
};
export const isOff = (list: string[], name: string) => list.includes(name) || (list.includes("*") && !list.includes(`!${name}`));
/** The list with one name switched on or off. */
export const switched = (list: string[], name: string, on: boolean) => { const rest = list.filter((x) => x !== name && x !== `!${name}`), say = on === list.includes("*"); return say ? [...rest, on ? `!${name}` : name] : rest; };
/** What is off in either. */
export const offInEither = (a: string[], b: string[]) => [...new Set([...a, ...b])].filter((x) => !x.startsWith("!") || !(isOff(a, x.slice(1)) || isOff(b, x.slice(1))));

/**
 * The other keys with something behind the name, `utopia:<name>:<what>`, where <what> is no app: a day, a relay, a storage, a workspace, a language, a tapped notification,
 * a copy of another key. `keys`: it says something about this device's keys or what was sealed with them, so it goes when they do (devicesync.ts eraseKeys, ADR 0172).
 */
export const DEVICE_KEYS = {
  aiday: {}, answered: {}, bad: {}, digest: {}, nostrAgain: {}, nostrMine: {}, nostrStuck: {}, source: {}, storeMine: {}, syncMoved: {}, syncRev: {}, syncV2: {}, tr: {}, ws: {},
  heldChanges: { keys: true }, // readable content that isn't in the library (hold.ts)
  heldWait: { keys: true }, heldWrote: { keys: true }, recoveryNote: { keys: true }, reseal: { keys: true }, storeWatch: { keys: true }, // file names, short hashes, a yes: none opens anything
  storeMode: { keys: true }, // with it gone, a storage counts as new: after a lock is undone, what a removed device put there meanwhile is held from the first round (sealed.ts)
  locks: {}, storePlain: {}, // which apps are locked, and Keep files readable: settings
  rules: {}, ruled: {}, // what a workspace's owner limits here, and the note of which apps it is about (ADR 0172)
  startOver: { keys: true }, startOverCopy: { keys: true }, startOverOwn: { keys: true }, // the library as it was before a new sync code, readable, the step it is at, and what this device had typed and not sent (packages/device/startOver.ts)
  oldCopy: { keys: true }, // the copy from before device keys is still on the relay (devicesync.ts retireOld)
  overSort: {}, // this device may not send yet: it has to outlive the keys, or a join under the same code would send unsorted
  floor: {}, // the form of the data here (ADR 0174, floor.ts)
  erasing: {}, // an erase that isn't finished: it has to outlive the keys
  orders: {}, manage: {}, manageHolds: {}, // orders with the highest number seen, and who manages whom: in no backup, so a restored one brings no old number back (ADR 0172)
} satisfies Record<string, { keys?: true }>;
const ofKeys = new RegExp(`^utopia:(${Object.entries(DEVICE_KEYS).filter(([, v]) => "keys" in v).map(([k]) => k).join("|")})(:|$)`);
/** Of the stored keys, those that go with this device's keys. */
export const keyTraces = (stored: string[]) => stored.filter((k) => ofKeys.test(k));

/** An app's data keys that are one device's screen state and computed cache. */
export const DEVICE_STATE = new Set(["view", "ui", "draft", "stats"]);
/** What a form is made of. Not `stats`: apps keep streaks and best scores there, and those are yours on every device. */
export const FORM = new Set(["view", "ui", "draft"]);

/** The library's own keys that live in IndexedDB on the web. */
const BIG = ["floor", "trash", "repo", "syncBase", "crdt", "unsent", "folderBase", "inbox", "conflicts", "gone", "startOverCopy"];
const big_ = new RegExp(`^utopia:(${appKeys("big").join("|")}):|^utopia:(${BIG.join("|")})$`), rescue_ = new RegExp(`^utopia:(${appKeys("rescue").join("|")}):|^utopia:trash$`);
/** A set-aside copy (`utopia:bad:<key>`) lives where its key does; a shared copy that didn't open (`utopia:bad:share:<app>`, ADR 0144) can be as large as the app's data. */
export const big = (k: string) => k.startsWith("utopia:bad:share:") || big_.test(k.replace(/^utopia:bad:/, ""));
export const rescued = (k: string) => rescue_.test(k);
