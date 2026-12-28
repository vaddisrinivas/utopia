// Everything a person can do by hand, the AI can do too (src/shell/commands.ts): each shell action is registered once and reached by the
// assistant's tools, the voice index (Siri, Shortcuts, Spotlight, Assistant, Gemini) and utopia://voice/run links; destructive ones wait
// for a person; each request gets only the tools its words find; the brain is this device's model first.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { parsePackage } from "@utopia/runtime/package";

vi.mock("expo", async () => ({ ...(await vi.importActual<object>("expo-modules-core")), isRunningInExpoGo: () => false, reloadAppAsync: async () => undefined, requireNativeView: () => () => null }));
vi.mock("expo-router", () => ({ router: { push: vi.fn() } }));
vi.mock("@utopia/device/lock", () => ({ lockedApp: () => null, settingsOpen: () => true, showAll: () => undefined, lockTo: () => undefined }));
vi.mock("@utopia/runtime/bundled", () => ({ catalog: async () => [] }));
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));
vi.doMock("@utopia/net/secrets", () => ({ secret: () => "", setSecret: () => undefined }));
const store = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k), clear: () => store.clear() } });
const { library } = await import("@utopia/device/device");
const { COMMANDS, command } = await import("../src/shell/commands");
const { tools, pick, asking, assistant, CORE } = await import("@utopia/ai/agent");
const { voice, voiceIndex, SHELL } = await import("@utopia/device/voice");
const { route, brain, setDeviceReady, DEVICE_CHARS, setCloud } = await import("@utopia/ai/brain");
const { overBudget, MAX_STEPS } = await import("@utopia/runtime/budget");
const { deviceModel, parseStep } = await import("@utopia/ai/deviceModel");
const opts = { toolCallId: "t", messages: [] } as never;
library.install(parsePackage(JSON.parse(readFileSync("apps/habits.utopia.json", "utf8"))));

// --- coverage: a state-changing call in a shell screen is a command, or says here why a person must do it themselves ---
const VERB = /^(set|install|remove|reset|clear|forget|lock|unlock|show|stop|start|pair|backup|restore|sign|connect|toggle|move|new|delete|rename|allow|publish|import|grant|revoke|join|sync|pin|keep|save|update|use|run|share|export|apply|enable|disable)/;
const MANUAL: Record<string, string> = {
  allowCars: "Settings → Modes' Use in cars: whether a car sees anything of Utopia is the person's own switch, off until they turn it on (ADR 0035); an assistant must not turn it on",
  move: "Home's edit mode (R10): a block is dragged or nudged on the person's own page, one step at a time with Undo; not an action an assistant runs",
  remove: "Home's edit mode (R10): a block leaves the person's own page with Undo bringing it back; not an action an assistant runs",
  importFromNotion: "Settings → Notion: the person pastes a link or token and ticks what to bring in; the apps it makes install through the Notion screen with one Undo",
  exportToNotion: "Settings → Notion: sends an app out as new Notion pages under a page the person ticks; an assistant must not write to a workspace on its own",
  restoreAll: "putting everything back to a time replaces many apps at once: the person reads the preview at Settings → Backup first, never an assistant call",
  removeMany: "Settings → Apps' bulk remove: each app goes the way the remove-app command already takes it, with one Undo for all",
  resetMany: "Settings → Apps' bulk reset: each app empties the way the clear-data command already does, with one Undo for all",
  settingsOf: "reads the rows installed apps add to Settings; it changes nothing",
  shownFor: "picks the text a managed device may show for an app; it changes nothing",
  setMyName: "your name is what you type at Settings → You; an assistant has nothing to set it from",
  startSyncWake: "runs once at start-up, not something a person does",
  "library.settle": "settling a conflict needs the two versions in front of you (the Compare screen); an assistant command would choose blind",
  runOne: "the /eval developer page scores the built-in model; it changes no app or data",
  removeDevice: "removing a device ends its access to your data: only the person at Settings → Devices, never an assistant call",
  // reads, not actions (their names only look like verbs)
  installed: "read", installable: "read", signedBy: "read", joining: "read",
  installNotion: "Settings → Notion: the install step of importFromNotion (same reason)", "library.granted": "read", "library.pinned": "read", "library.shareAsks": "read", "library.shareOf": "read", "library.shares": "read", "library.sharedBase": "read",
  "library.signer": "read", "library.syncedAt": "read", "library.syncedVia": "read", connectorProblems: "a check", "library.setRoutes": "the sync order is typed in Settings → Storage; sync itself is a command", lockedApp: "read", usedThisWeek: "read", starterIds: "read", connectorAsks: "read", newCode: "makes a code", newId: "makes an id", showLabels: "read",
  // the shell starting up or working underneath, not a person's action
  startFlows: "start-up", revokeFlow: "the Revoke approval button in Data, for the person only (never the assistant)", setHere: "a screen says where it is, for the assistant (here.ts)", startModes: "start-up", startWidget: "start-up", useCar: "a hook that reads the car state", publishOSIndex: "offers the search index to the OS", shownApps: "read", showsWidget: "read", startButtons: "start-up", runQuick: "a quick action runs its own command or app action", startPushTaps: "start-up", startReminders: "start-up", "library.syncSoon": "after a change", "library.grantShown": "the permission page's own Allow, for what it showed; the command is allow_app", "library.apply": "inside sync and import",
  restoreApp: "restore_backup: a picked backup is a file the person chooses", setReadable: "storage_local: a Settings → Storage switch",
  "library.keep": "History before a change (edit_list and every command that changes data keep one)", "library.save": "app data: edit_list and each app's actions",
  "library.syncFolder": "sync_now (library.sync runs it)", runLink: "links are a surface of their own", runFromLink: "links are a surface of their own", toggleOpen: "a folder opening on screen",
  // a secret, a sign-in, a passkey, a picker or a trust choice: the person does it; the matching command opens its page
  "library.setKey": "a secret typed by the person (Settings → AI)", "library.setAiUrl": "where your data goes: typed by the person (cloud_ai picks device or cloud)", setSecret: "a secret",
  setCred: "an account's token", forgetGoogle: "with an account's token", signIn: "an account's sign-in", signInGoogle: "Google's sign-in (sign_in_google opens it)", setGoogleClient: "a Google client id, typed",
  connectCloud: "a cloud's sign-in (backup_to)", forgetCloud: "with a cloud's sign-in (backup_to)", connectDrive: "Google's sign-in", connectDrime: "a Drime sign-in", forgetDrive: "storage_local", forgetFolder: "storage_local", forgetDrime: "storage_local",
  installPack: "a language file the person pastes (set_language then picks it)", removePack: "with the language pack list (set_language)",
  lockWithPasskey: "a passkey", unlockWithPasskey: "a passkey", setPasskeyOn: "a passkey", unlock: "the device's own unlock", keepStorage: "the browser's own prompt",
  restoreBackup: "a file the person picks (restore_backup opens Backup)", exportCsv: "a file the person saves", setIconOverride: "a picture the person picks", clearIconOverride: "with the icon picker", setFolderCover: "a picture the person picks",
  "library.allowOne": "the person's yes to one new thing an updated app asks for: only on the consent page and in App settings, never an assistant call", "library.allowedWhole": "read",
  "library.setSources": "trusting a publisher: typed by the person", setRelayOn: "where server calls go: the person's choice", setFormat: "the Publish screen's own choice", showKeepNote: "a note sheet on screen",
  // live sharing with other people: the Share sheet, with names the person types
  "library.share": "sharing with people (Share sheet)", "library.removeMember": "sharing with people", "library.syncShared": "sharing with people", "library.shareSent": "only reads: has this share reached its relay (the Share sheet waits for it before it shows the link)", shareText: "the OS share sheet", sharePackage: "the OS share sheet (share_app gives the link)",
};
function uiVerbs(): Set<string> {
  const files: string[] = [], walk = (d: string) => readdirSync(d).forEach((f) => { const p = join(d, f); if (statSync(p).isDirectory()) walk(p); else if (p.endsWith(".tsx") || /shell\/sys$|src\/parts/.test(d)) files.push(p); }); // system apps' ops are .ts
  walk("src/shell"); walk("src/app"); walk("src/parts");
  const out = new Set<string>();
  for (const f of files) {
    const src = readFileSync(f, "utf8"), imported = new Set<string>();
    for (const m of src.matchAll(/import \{([^}]*)\} from "((?:\.|@utopia\/)[^"]*(utopia|native|runner|undo|home|strings|lock)[^"]*)"/g)) for (const n of m[1].split(",")) { const x = n.trim().split(/\s+as\s+/).pop(); if (x && !x.startsWith("type ")) imported.add(x); }
    for (const m of src.matchAll(/\b(library\.(\w+)|(\w+))\(/g)) { const bare = m[2] ?? m[3]; if (VERB.test(bare) && (m[2] || imported.has(bare))) out.add(m[2] ? `library.${m[2]}` : bare); }
  }
  return out;
}

describe("every manual action is a command", () => {
  const src = readFileSync("src/shell/commands.ts", "utf8");
  it("covers each state-changing call in the shell's screens", () => {
    const verbs = [...uiVerbs()];
    expect(verbs.length).toBeGreaterThan(50);
    const missing = verbs.filter((v) => !MANUAL[v] && !new RegExp(`\\b${v.replace("library.", "")}\\(`).test(src));
    expect(missing, "add a command to src/shell/commands.ts, or a reason to MANUAL here").toEqual([]);
  });
  it("names each command once, with a title, words and a runner", () => {
    expect(new Set(COMMANDS.map((c) => c.id)).size).toBe(COMMANDS.length);
    for (const c of COMMANDS) { expect(c.id).toMatch(/^[a-z_]+$/); expect(c.about.length).toBeGreaterThan(10); expect(c.about).not.toContain("`"); } // read by a person in Settings: plain text, no markdown ticks
  });
  it("is reached by the assistant, the voice index and links", async () => {
    const t = tools(), index = voiceIndex().apps.find((a) => a.id === SHELL)!;
    for (const c of COMMANDS) {
      expect(t[c.id], `tool ${c.id}`).toBeDefined();
      expect(index.actions.map((a) => a.id), `voice ${c.id}`).toContain(c.id);
      expect((await voice({ do: "run", app: SHELL, action: c.id })).open, `link ${c.id}`).toMatch(new RegExp(`^voice/run\\?.*action=${c.id}`)); // a link always confirms
    }
  });
});

// --- surfaces: every command is reachable from the assistant, Siri / Shortcuts (its own typed action), Android (AppFunctions, links, launcher
// shortcuts), the Actions widget and notification buttons, or says in NOT_QUICK why a fixed button can't do it ---
describe("every command reaches every surface", async () => {
  const { NOT_QUICK, addQuick, askOf, linkOf, quick, removeQuick, runTapped } = await import("@utopia/device/quick");
  const { askFor, category } = await import("@utopia/native/reminders");
  const { commandsSwift } = (await import("../plugins/voice.js")).default as unknown as { commandsSwift: (c: unknown) => string };
  const manifest = COMMANDS.map((c) => ({ id: c.id, title: c.title, about: c.about, ...(c.destructive && { destructive: true }),
    params: Object.entries(c.params ?? {}).map(([name, d]) => ({ name, type: d.type, about: d.about, ...(d.enum && { enum: [...d.enum] }), ...(d.optional && { optional: true }) })) }));
  it("gives Shortcuts one typed action per command (plugins/voice/commands.json; update with -u)", async () => {
    await expect(`${JSON.stringify(manifest, null, 1)}\n`).toMatchFileSnapshot("../plugins/voice/commands.json");
    const swift = commandsSwift(manifest);
    for (const c of COMMANDS) expect(swift, c.id).toContain(`"action": "${c.id}"`);
    expect(swift).toMatch(/enum UtopiaSetThemeValue: String, AppEnum \{\n  case v0 = "system"/);
    expect(swift).toContain('if let v = `minutes` { r["minutes"] = String(format: "%g", v) }');
    expect(swift).toContain('r["arg.app"] = `app`'); // not the request's own app
    expect((await voice({ do: "run", app: SHELL, action: "move_app", args: { "arg.app": "habits", folder: "Health" } }, true)).text).toBe("Moved Habits to Health");
  });
  it("puts each on a widget, a launcher shortcut and a notification button, or says why not", async () => {
    for (const c of COMMANDS) {
      if (NOT_QUICK[c.id]) { expect(NOT_QUICK[c.id].length, c.id).toBeGreaterThan(10); continue; }
      const q = addQuick(askOf(c.id, "habits"));
      expect(linkOf(q), c.id).toMatch(new RegExp(`^utopia://voice/run\\?.*action=${c.id}&.*key=\\w{20,}`));
      expect(askFor("run", { app: "shell", id: "x", title: "t", body: "", run: q.ask }), c.id).toEqual(q.ask);
      expect(await category({ run: q.ask }), c.id).toBe(c.destructive ? "utopia.sure" : "utopia.run");
      removeQuick(q.key);
    }
    expect(Object.keys(NOT_QUICK).every((id) => COMMANDS.some((c) => c.id === id))).toBe(true);
    expect(quick()).toEqual([]);
  });
  it("runs a widget's taps once each, a destructive one through the confirm screen", async () => {
    const dark = addQuick(askOf("set_theme", "dark")), clear = addQuick(askOf("clear_inbox"));
    const said: string[] = [], tapped = [{ k: dark.key, at: 1 }, { k: clear.key, at: 2 }];
    await runTapped(tapped, (d) => said.push(d.open ?? d.text));
    await runTapped(tapped, (d) => said.push(d.text)); // already ran
    expect(said).toEqual(["Theme: dark", expect.stringMatching(/^voice\/run\?app=shell&action=clear_inbox/)]);
  });
  it("gives an app's reminder Done, Log and Reply", () => {
    const r = { app: "habits", id: "r1", title: "Stretch", body: "" };
    expect(askFor("done", r)).toBeNull(); // nothing to run: the button just clears it
    expect(askFor("done", { ...r, done: "check" })).toEqual({ do: "run", app: "habits", action: "check" });
    expect(askFor("log", r)).toEqual({ do: "add", app: "habits", text: "Stretch" });
    expect(askFor("reply", r, "Yoga")).toEqual({ do: "add", app: "habits", text: "Yoga" });
    expect(askFor("reply", { ...r, run: { do: "ask" } }, "how far?")).toEqual({ do: "ask", text: "how far?" });
  });
});

describe("destructive steps wait for a person", () => {
  it("the question before an app is put back says when and why its version was kept, in the person's language", async () => {
    const { setLang } = await import("../src/shell/strings");
    library.keep("habits", "Before an import");
    setLang("de");
    try { expect(COMMANDS.find((c) => c.id === "restore_version")!.asks!({ app: "habits" })).toMatch(/^, gesichert .*\(Vor einem Import\)$/); } finally { setLang(null); }
  });
  it("asks in the chat, naming the app and the action", async () => {
    const t = tools();
    for (const c of COMMANDS) { // the ones that add an app look it up first, so they answer later
      const n = t[c.id].needsApproval;
      expect(typeof n === "function" ? await (n as (a: object, o: never) => unknown)({ id: "x", description: "x" }, {} as never) : n, c.id).toBe(!!c.destructive);
    }
    expect(asking("remove_app", { app: "habits" })).toBe("Remove an app: Habits?");
    expect(asking("edit_list", { app: "habits", list: "habits", remove: "a" })).toBe("Remove an item from Habits's habits?");
  });
  it("opens the confirm screen from Siri; runs once a person said yes there", async () => {
    store.set("utopia:nearby", "false");
    const asked = await voice({ do: "run", app: "Utopia", action: "clear inbox" }, true);
    expect(asked.open).toMatch(/^voice\/run\?app=shell&action=clear_inbox/);
    library.note({ app: "habits", text: "hi" } as never);
    expect((await voice({ do: "run", app: SHELL, action: "clear_inbox" }, true, undefined, true)).text).toBe("Inbox cleared");
    expect(library.inbox()).toEqual([]);
  });
  it("runs a harmless one straight from Siri, said words filling its first value", async () => {
    expect((await voice({ do: "run", app: SHELL, action: "pin app", text: "habits" }, true)).text).toBe("Pinned Habits");
  });
  it("checks params before running", async () => {
    expect(await command("set_theme", { value: "purple" })).toMatchObject({ ok: false });
    expect(await command("remove_app", {})).toMatchObject({ ok: false, text: expect.stringMatching(/say/) });
    expect(await command("set_theme", { value: "dark" })).toMatchObject({ ok: true });
    expect(store.get("utopia:theme")).toBe("dark");
  });
});

describe("tool search", () => {
  const all = tools();
  it("sends only the tools a request's words find, plus the core ones", () => {
    const got = pick(all, "turn on dark mode please");
    expect(got).toEqual(expect.arrayContaining([...CORE.filter((n) => all[n] || n === "more_tools").filter((n) => n !== "more_tools"), "set_theme"]));
    expect(got.length).toBeLessThan(Object.keys(all).length / 3);
    expect(pick(all, "sync my devices now")).toContain("sync_now");
    expect(pick(all, "clear the data of habits")).toContain("clear_app_data");
    expect(pick(all, "back up everything")).toContain("backup_now");
  });
  it("gives a device model fewer tools", () => {
    expect(pick(all, "sync backup theme language", 4).length).toBeLessThanOrEqual(CORE.length + 4);
  });
});

describe("the brain", () => {
  it("routes to the device first, the cloud when asked, too big or no device", () => {
    expect(route({ device: true, cloud: true })).toBe("device");
    expect(route({ device: true, cloud: true, now: true })).toBe("cloud");
    expect(route({ device: true, cloud: true, always: true })).toBe("cloud");
    expect(route({ device: true, cloud: true, size: DEVICE_CHARS + 1 })).toBe("cloud");
    expect(route({ device: true, cloud: true, big: true })).toBe("cloud");
    expect(route({ device: false, cloud: true })).toBe("cloud");
    expect(route({ device: true, cloud: false, big: true })).toBe("device"); // no key: never the cloud
    expect(route({ device: true, cloud: false, now: true })).toBe("device");
    expect(route({ device: false, cloud: false })).toBeNull();
  });
  it("never picks a cloud without a key or server you set", () => {
    setDeviceReady(false);
    expect(brain({ now: true })).toBeNull();
    setDeviceReady(true);
    expect(brain({ now: true })).toMatchObject({ where: "device", label: expect.stringMatching(/^On this device/) });
    library.setAiUrl("http://localhost:11434/v1"); // a server you set (a key works the same; secrets are stubbed here)
    expect(brain()?.where).toBe("device");
    expect(brain({ now: true })?.where).toBe("cloud");
    setCloud(true);
    expect(brain()?.where).toBe("cloud");
    setCloud(false);
  });
  it("runs the tool loop on the device model, which picks a tool as JSON", async () => {
    expect(parseStep('{"tool":"set_theme","args":{"value":"dark"}}', ["set_theme"])).toMatchObject([{ type: "tool-call", toolName: "set_theme", input: '{"value":"dark"}' }]);
    expect(parseStep('{"tool":"nope"}', ["set_theme"])[0].type).toBe("text");
    expect(parseStep("Just words", [])).toEqual([{ type: "text", text: "Just words" }]);
    const said: string[] = [];
    const m = deviceModel({ name: "test", small: true, reply: async (msgs) => (said.push(msgs[0].content), '{"reply":"Done"}') });
    const r = await m.doGenerate({ prompt: [{ role: "user", content: [{ type: "text", text: "dark mode" }] }], tools: [{ type: "function", name: "set_theme", description: "Light or dark", inputSchema: {} }] } as never);
    expect(r.content).toEqual([{ type: "text", text: "Done" }]);
    expect(said[0]).toContain("set_theme");
    setDeviceReady(true);
    expect(assistant({ messages: [{ role: "user", content: "dark mode" }] })).not.toBeNull();
  });
  it("stops the loop at the step or token budget", () => {
    const step = (n: number) => ({ usage: { totalTokens: n } });
    expect(overBudget([step(10)])).toBe(false);
    expect(overBudget(Array.from({ length: MAX_STEPS }, () => step(1)))).toBe(true);
    expect(overBudget([step(200_000)])).toBe(true);
  });
  it("keeps Claude's system prompt and tools cached", () => {
    const src = readFileSync("packages/ai/agent.ts", "utf8");
    expect(src).toMatch(/anthropic: \{ cacheControl: \{ type: "ephemeral" \} \}/);
  });
});

it("chat tools still run (sanity)", async () => {
  const r = await tools().edit_list.execute!({ app: "habits", list: "habits", add: { name: "Read" } }, opts);
  expect(r).toMatchObject({ ok: true });
});

describe("what a command says is what it does", () => {
  it("putting an app back names the version it goes to (SHELL2-4)", async () => {
    library.save("habits", { habits: [{ id: "a", name: "Kept" }] });
    library.keep("habits", "Before an import");
    library.save("habits", { habits: [{ id: "a", name: "Later" }] });
    const when = new Date(library.history("habits")[0].at).toLocaleString();
    for (const q of [asking("restore_version", { app: "Habits" }), (await import("@utopia/device/voice")).names({ do: "run", app: SHELL, action: "restore_version", text: "habits" }).action]) {
      expect(q).toContain(when);
      expect(q).toContain("Before an import");
      expect(q).not.toMatch(/last change/);
    }
    expect(asking("restore_version", { app: "nope" })).toContain("nope");
  });
  it("sync now says when nothing was synced, here and in Settings (SHELL2-5)", async () => {
    const { sync } = await import("../src/shell/sys/sync"), round = vi.spyOn(library, "sync").mockResolvedValue(false), on = vi.spyOn(library, "syncConfig").mockReturnValue({ relay: "google", code: "c" });
    for (const said of [(await command("sync_now")).text, await sync.ops!.now({}, {})]) expect(said).toBe("Not synced: sign in to Google again");
    on.mockReturnValue({ relay: "https://relay.example", code: "c" });
    expect((await command("sync_now")).text).toMatch(/^Not synced/);
    round.mockRestore(); on.mockRestore();
  });
  it("signing out of Google leaves sync through another relay on (SHELL2-7)", async () => {
    vi.doMock("@utopia/runtime/session/drive", () => ({ signOutGoogle: async () => undefined }));
    const on = vi.spyOn(library, "syncConfig").mockReturnValue({ relay: "https://relay.example", code: "c" }), set = vi.spyOn(library, "setSync").mockReturnValue(undefined as never);
    expect(await command("sign_out_google")).toMatchObject({ ok: true });
    expect(set).not.toHaveBeenCalled();
    on.mockReturnValue({ relay: "google", code: "c" });
    await command("sign_out_google");
    expect(set).toHaveBeenCalledWith(null);
    on.mockRestore(); set.mockRestore();
  });
  it("turning One tool on waits for a yes (AI-5)", () => {
    expect(COMMANDS.find((c) => c.id === "one_tool")!.destructive).toBe(true);
  });
});
