// App schedules: actions that run on their own while Utopia is open, once per due time (never a backlog), through the headless runner.
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CATALOG_ID, KEYS, lint, scheduleOf, schedules, type UtopiaPackage } from "@utopia/runtime/package";
import { checkV1 as check, parseV1 as parsePackage } from "./support/v1";

const fg = vi.hoisted(() => ({ on: (_: string) => undefined as unknown }));
vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), AccessibilityInfo: { isReduceTransparencyEnabled: async () => false, addEventListener: () => ({ remove() {} }) }, ...(({ Platform: { OS: "web" }, Alert: {}, Linking: {}, Share: {}, AppState: { addEventListener: (_: string, f: (s: string) => unknown) => ((fg.on = f), { remove() {} }) } })) }));
vi.mock("@utopia/util/switches.json", () => import("./support/switchesOn")); // managed devices ship switched off; the workplace case needs them on
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));

const store = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k), clear: () => store.clear() } });
const { library } = await import("@utopia/device/device");
const { perms } = await import("@utopia/runtime/perms");
const { actionTargets, flowRuns, runSchedules, startFlows } = await import("@utopia/runner/flows");
const { runHeadless } = await import("@utopia/runner/headless");
const { runDue, scheduleText, actionName } = await import("@utopia/runner/schedule");
const { lastDue } = await import("@utopia/util/recur");
const { SYSTEM } = await import("@utopia/ai/prompt");

const actions = {
  resetDay: [{ set: "/done", to: 0 }, { inc: "/resets" }, { toast: "New day" }],
  add: [{ inc: "/done" }],
  ping: [{ inc: "/resets" }, { native: "notify", args: { body: "hi", inSeconds: 60 } }],
  scanIt: [{ if: true, then: [{ native: "scan", into: "/code" }] }],
};
const failing = {
  broken: [{ inc: "/resets" }, { add: "/done", item: {} }], // fails before any wait: rolled back
  halfway: [{ native: "device", into: "/seen" }, { inc: "/resets" }, { add: "/done", item: {} }], // fails after a wait: kept in memory, never saved
};
const app = (schedule: unknown, permissions = ["notify", "camera"], acts: object = actions): UtopiaPackage => ({
  name: "Day", description: "One day at a time",
  utopia: { v: 1, id: "day", permissions, actions: acts, schedule } as never,
  messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: CATALOG_ID, dataModel: { done: 0, resets: 0, code: "" }, components: [{ id: "root", component: "Button", child: "t", action: { event: { name: "add" } } }, { id: "t", component: "Text", text: "Add" }] } }],
}) as UtopiaPackage;
/** Local time, in whatever zone the test set. */
const at = (y: number, mo: number, d: number, h = 0, mi = 0) => new Date(y, mo - 1, d, h, mi).getTime();
const H = 3_600_000;
const zone = process.env.TZ;
afterAll(() => { if (zone === undefined) delete process.env.TZ; else process.env.TZ = zone; });

it("a background run waits for the schedules the start of Utopia began just before: ended first, the system would cut them off", async () => {
  process.env.TZ = "UTC"; store.clear();
  library.install(app([{ run: "resetDay", every: "day", at: "00:00" }])); library.grant("day");
  await runDue(at(2026, 12, 9, 12));
  void runDue(at(2026, 12, 10, 12));
  await runSchedules(at(2026, 12, 10, 12));
  expect((library.data("day") as { resets?: number } | null)?.resets).toBe(1);
  library.remove("day"); store.clear();
});

describe("schedule in the file format", () => {
  it("has the full new-field set: type, allowed keys, prompt line", () => {
    expect(KEYS.utopia).toContain("schedule");
    expect(KEYS.schedule).toEqual(["run", "every", "at", "days"]);
    expect(SYSTEM).toContain('"schedule": [{"run": "<action>", "every": "hour"|"day"|"week"|"month", "at": "HH:MM", "days": ["mon","thu"]}]');
  });

  it("check() refuses a run that isn't an action or that needs the screen; a scheduled action needs no button", () => {
    const good = app([{ run: "resetDay", every: "day", at: "00:00" }, { run: "ping", every: "hour", days: ["mon"] }]);
    expect(check(good)).toEqual([]);
    expect(lint(good).filter((w) => /resetDay|schedule/.test(w))).toEqual([]); // no "no button triggers it" for resetDay
    expect(check(app([{ run: "resetDy" }, { every: "day" }, "resetDay", { run: "scanIt" }]))).toEqual([
      'schedule 0: run "resetDy" isn\'t one of its actions; did you mean resetDay?',
      "schedule 1: run must name one of its actions; use resetDay, add, ping, scanIt",
      "schedule 2: run must name one of its actions; use resetDay, add, ping, scanIt",
      "schedule 3: scanIt uses scan, which needs the app on screen; a schedule runs without it",
    ]);
  });

  it("lint() warns about what it can't read, which never runs, and install still works", () => {
    const bad = app({ run: "resetDay" });
    expect(lint(bad)).toContain('schedule: must look like [{"run": "<action>", "every": "day", "at": "HH:MM"}]');
    const odd = app([{ run: "resetDay", evry: "day" }, { run: "resetDay", every: "minute" }, { run: "resetDay", at: "25:00" }, { run: "resetDay", days: ["someday"] }, { run: "resetDay", every: "month", days: ["mon"] }]);
    expect(check(odd)).toEqual([]);
    expect(lint(odd).filter((w) => w.startsWith("schedule"))).toEqual([
      'schedule 0: unknown key "evry"; did you mean every?',
      'schedule 1: every "minute" isn\'t known, so it never runs; use hour, day, week, month',
      'schedule 2: at "25:00" isn\'t a time like "07:30", so it never runs',
      'schedule 3: days must be weekdays like ["mon","thu"], so it never runs',
      "schedule 4: a month runs on the 1st, so days are left out",
    ]);
    expect(schedules(odd).map((s) => s.every)).toEqual(["day", "month"]); // the unknown key is ignored; 1-3 are skipped
    expect(parsePackage(odd).utopia.id).toBe("day");
  });

  it("reads defaults: every day at 00:00, a week on Monday, a month on the 1st", () => {
    expect(scheduleOf({ run: "a" })).toEqual({ run: "a", every: "day", h: 0, m: 0, days: undefined });
    expect(scheduleOf({ run: "a", every: "week", at: "7:05" })).toEqual({ run: "a", every: "week", h: 7, m: 5, days: [1] });
    expect(scheduleOf({ run: "a", every: "day", days: ["thu", "Mon"] })?.days).toEqual([1, 4]);
    expect(scheduleOf({ run: "a", every: "month", days: ["mon"] })).toEqual({ run: "a", every: "month", h: 0, m: 0 });
  });

  it("says each entry in words", () => {
    const say = (s: object) => scheduleText(scheduleOf({ run: "resetDay", ...s })!);
    expect(say({})).toBe("Runs Reset day every day at 00:00");
    expect(say({ every: "hour", at: "00:15" })).toBe("Runs Reset day every hour at :15");
    expect(say({ every: "hour", days: ["sat", "sun"] })).toBe("Runs Reset day every hour on Sun and Sat");
    expect(say({ days: ["mon", "wed", "fri"], at: "07:30" })).toBe("Runs Reset day every Mon, Wed and Fri at 07:30");
    expect(say({ every: "week", at: "09:00" })).toBe("Runs Reset day every week on Mon at 09:00");
    expect(say({ every: "month" })).toBe("Runs Reset day on the 1st of every month at 00:00");
    expect([actionName("reset_day"), actionName("roll-over"), actionName("go")]).toEqual(["Reset day", "Roll over", "Go"]);
  });
});

describe.each(["America/New_York", "Europe/London", "Asia/Kolkata"])("when an entry is due, in %s", (tz) => {
  beforeEach(() => void (process.env.TZ = tz));
  const due = (s: object, now: number) => lastDue(scheduleOf({ run: "a", ...s })!, now);

  it("the latest due time at or before now, for each kind", () => {
    expect(due({ at: "07:30" }, at(2026, 12, 9, 7, 29))).toBe(at(2026, 12, 8, 7, 30)); // Wed just before: Tuesday's
    expect(due({ at: "07:30" }, at(2026, 12, 9, 7, 30))).toBe(at(2026, 12, 9, 7, 30));
    expect(due({ every: "hour", at: "00:45" }, at(2026, 12, 9, 0, 10))).toBe(at(2026, 12, 8, 23, 45));
    expect(due({ every: "hour", at: "00:45" }, at(2026, 12, 9, 13, 50))).toBe(at(2026, 12, 9, 13, 45));
    expect(due({ every: "hour", days: ["mon"] }, at(2026, 12, 9, 13, 50))).toBe(at(2026, 12, 7, 23, 0)); // Wednesday: Monday's last hour
    expect(due({ every: "week" }, at(2026, 12, 9, 12))).toBe(at(2026, 12, 7)); // Monday 00:00
    expect(due({ days: ["sat", "sun"], at: "10:00" }, at(2026, 12, 9, 12))).toBe(at(2026, 12, 6, 10));
    expect(due({ every: "month", at: "08:00" }, at(2026, 3, 1, 7))).toBe(at(2026, 2, 1, 8)); // the 1st, before 08:00: last month's
    expect(due({ every: "month" }, at(2026, 8, 15))).toBe(at(2026, 8, 1));
  });
});

describe("across daylight saving (New York: 8 March and 1 November 2026)", () => {
  beforeEach(() => void (process.env.TZ = "America/New_York"));
  const due = (s: object, now: number) => lastDue(scheduleOf({ run: "a", ...s })!, now);

  it("a daily time stays at that local time, 23 or 25 hours apart", () => {
    expect(due({}, at(2026, 3, 8, 23, 59))).toBe(at(2026, 3, 8));
    expect(due({}, at(2026, 3, 9)) - due({}, at(2026, 3, 8))).toBe(23 * H);
    expect(due({}, at(2026, 11, 2)) - due({}, at(2026, 11, 1))).toBe(25 * H);
    expect(due({ at: "02:30" }, at(2026, 3, 8, 12))).toBe(at(2026, 3, 8, 3, 30)); // 02:30 doesn't exist that day: once, at 03:30
  });

  it("hourly runs once in the repeated hour and skips none when clocks go forward", () => {
    const first = at(2026, 11, 1, 1, 30), again = first + H; // 01:30 happens twice
    expect(due({ every: "hour", at: "00:30" }, first)).toBe(first);
    expect(due({ every: "hour", at: "00:30" }, again)).toBe(first); // the second 01:30 is the same due time: not due again
    expect(due({ every: "hour", at: "00:30" }, again + H)).toBe(again + H); // 02:30
    expect(due({ every: "hour", at: "00:30" }, at(2026, 3, 8, 3, 30))).toBe(at(2026, 3, 8, 3, 30));
    expect(at(2026, 3, 8, 3, 30) - at(2026, 3, 8, 1, 30)).toBe(H); // 02:30 never was: 01:30 then 03:30
  });
});

describe("runs while Utopia is open", () => {
  let stop: () => void;
  const data = () => library.data("day") as { done: number; resets: number; seen?: unknown };
  const install = (schedule: unknown, permissions = ["notify", "camera"], grant = true, more: object = {}) => {
    library.install(app(schedule, permissions, { ...actions, ...failing, ...more }));
    library.save("day", { done: 3, resets: 0, code: "" });
    if (grant) library.grant("day");
  };
  beforeEach(() => {
    process.env.TZ = "Europe/London";
    store.clear();
    vi.useFakeTimers();
    vi.setSystemTime(at(2026, 12, 7, 10)); // Monday 10:00
  });
  afterEach(() => (stop?.(), vi.useRealTimers()));

  it("first sight only starts counting; then each due time runs once, into the run list, and the open screen hears of it", async () => {
    install([{ run: "resetDay", at: "00:00" }]);
    stop = startFlows(); // runs due entries at once: none yet, as nothing has been seen before
    expect(data()).toEqual({ done: 3, resets: 0, code: "" });
    const heard: string[] = [], saved: string[] = [], off = [library.onChange((c) => c.why === "save" && heard.push(c.id)), library.onSave((id) => saved.push(id))];
    expect(await runDue(at(2026, 12, 7, 23, 59))).toBe(0); // not due: today's 00:00 came before it was seen
    expect(await runDue(at(2026, 12, 8))).toBe(1); // Tuesday 00:00
    expect(data()).toEqual({ done: 0, resets: 1, code: "" });
    expect(await runDue(at(2026, 12, 8, 0, 30))).toBe(0); // ran already
    expect(flowRuns()[0]).toMatchObject({ flow: "Day schedule", item: "Reset day", ok: true, text: "New day" });
    expect([heard, saved]).toEqual([["day"], ["day"]]); // saved through library.save, so workflows and sync see it
    off.forEach((f) => f());
  });

  it("after days away, one catch-up, not one per day missed; the return to the foreground runs it", async () => {
    install([{ run: "resetDay" }]);
    stop = startFlows();
    vi.setSystemTime(at(2026, 12, 11, 9)); // Friday: Tue, Wed, Thu and Fri were due
    fg.on("active");
    await vi.waitFor(() => expect(data().resets).toBe(1));
    expect(await runDue(at(2026, 12, 11, 9, 1))).toBe(0);
    expect(await runDue(at(2026, 12, 12))).toBe(1);
    expect(data().resets).toBe(2);
  });

  it("a failing action leaves the data as it was, and goes to the run list and once to the inbox", async () => {
    install([{ run: "broken" }, { run: "halfway", every: "hour" }]);
    stop = startFlows();
    expect(await runDue(at(2026, 12, 8))).toBe(2);
    expect(data()).toEqual({ done: 3, resets: 0, code: "" }); // halfway's inc and device result were never saved
    expect(flowRuns().slice(0, 2).map((r) => [r.item, r.ok])).toEqual([["Halfway", false], ["Broken", false]]);
    expect(flowRuns()[1].text).toMatch(/add needs a list at \/done/);
    expect(library.inbox()).toEqual([expect.objectContaining({ app: "day", title: "Day schedule failed", body: "add needs a list at /done" })]); // both failed the same way: noted once
    expect(library.inbox()[0].src).toEqual({ kind: "schedule" }); // the action's own words: the inbox hides a note with a source while its app is locked
    expect(await runDue(at(2026, 12, 8, 1))).toBe(1); // halfway again
    expect(flowRuns()[0]).toMatchObject({ item: "Halfway", ok: false });
    expect(library.inbox()).toHaveLength(1);
  });

  it("an app whose schedule never returns holds up no other; it is listed as failed, runs again next time, and saves nothing if it comes back late", async () => {
    const { natives } = await import("@utopia/native/registry"), back: ((v: unknown) => void)[] = [];
    const slow = vi.spyOn(natives.get("device")!, "run").mockImplementation(() => new Promise((r) => void back.push(r)) as never);
    install([{ run: "seen", every: "hour" }], undefined, true, { seen: [{ native: "device", into: "/seen" }, { inc: "/resets" }] });
    const other = app([{ run: "resetDay", every: "hour" }]);
    library.install({ ...other, name: "Other", utopia: { ...other.utopia, id: "other" } } as never);
    library.grant("other");
    const others = () => (library.data("other") as { resets?: number } | undefined)?.resets ?? 0, mine = () => flowRuns().filter((r) => r.flow === "Day schedule");
    await runDue(at(2026, 12, 7, 10));
    const first = runDue(at(2026, 12, 7, 11));
    await vi.advanceTimersByTimeAsync(1000);
    void runDue(at(2026, 12, 7, 12)); // the next check, the first still going: Other's turn comes, Day's waits
    await vi.advanceTimersByTimeAsync(1000);
    expect([others(), back.length]).toEqual([2, 1]);
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect(await first).toBe(2);
    expect(mine()).toMatchObject([{ ok: false, text: "Stopped: this run took too long" }]);
    void runDue(at(2026, 12, 7, 12, 10));
    await vi.advanceTimersByTimeAsync(1000);
    expect(back.length).toBe(2);
    back.forEach((r) => r({ os: "x" })); // the one given up comes back beside the new one: only the new one counts
    await vi.advanceTimersByTimeAsync(1000);
    expect(data().resets).toBe(1);
    expect(mine().map((r) => r.ok)).toEqual([true, false]);
    slow.mockRestore();
  });

  it("a native you switched off is refused and nothing is saved; a native that needs the screen never runs", async () => {
    install([{ run: "ping", every: "hour" }]);
    perms.allow("day", "notify", false);
    stop = startFlows();
    expect(await runDue(at(2026, 12, 7, 11))).toBe(1);
    expect(flowRuns()[0]).toMatchObject({ ok: false, text: "Day may not use notify: turn it on in Settings" });
    expect(data().resets).toBe(0);
    expect(await runHeadless("day", "scanIt")).toEqual({ ok: false, text: "Day can't use scan without its screen" });
    expect(await runHeadless("day", "nope")).toEqual({ ok: false, text: "Day has no action nope" });
    expect(data()).toEqual({ done: 3, resets: 0, code: "" });
  });

  it("an app you haven't allowed is skipped, and what came due meanwhile doesn't run once you allow it", async () => {
    install([{ run: "ping" }], ["notify"], false);
    stop = startFlows();
    expect(await runDue(at(2026, 12, 9, 12))).toBe(0); // Tue and Wed were due: skipped
    expect(await runHeadless("day", "ping")).toEqual({ ok: false, text: "Day isn't allowed yet: open it once" });
    library.grant("day");
    expect(await runDue(at(2026, 12, 9, 13))).toBe(0);
    perms.allow("day", "notify", false); // the run itself is refused: nothing reaches a real notification here
    expect(await runDue(at(2026, 12, 10))).toBe(1);
    expect(flowRuns()).toHaveLength(1);
  });

  it("an app can ask to run an action in the background: the same rules as a schedule entry", async () => {
    const { natives } = await import("@utopia/native/registry");
    const run = natives.get("background")!.run!, call = (a: Record<string, unknown>) => run({ kind: "background", args: a, a, text: "", web: true, app: "day" }) as Promise<string[]>;
    install(undefined, ["background", "notify", "camera"]);
    await expect(call({ run: "nope", every: "day" })).rejects.toThrow("no action nope");
    await expect(call({ run: "scanIt", every: "day" })).rejects.toThrow("needs the screen");
    const by = app(undefined, ["background", "notify", "camera"], { ...actions, viaScan: [{ call: "scanIt" }] }); // the picker is one action further on
    by.utopia.settings = [{ label: "Scan", type: "switch", path: "/on", run: "viaScan" }] as never;
    library.install(by); library.grant("day");
    await expect(call({ run: "viaScan", every: "day" })).rejects.toThrow("needs the screen");
    expect(lint(by)).toContain("settings 0: run viaScan uses scan, which needs the app on screen; it runs without it");
    library.setFlows("day", true);
    expect(actionTargets().map((x) => x.value).sort()).toEqual(["day/add", "day/ping", "day/resetDay"]); // a rule is offered neither
    install(undefined, ["background", "notify", "camera"]);
    await expect(call({ run: "resetDay", every: "yearly" })).rejects.toThrow("Say when");
    stop = startFlows();
    expect(await call({ run: "resetDay", at: "00:00" })).toEqual(["Runs Reset day every day at 00:00"]);
    expect(await call({})).toHaveLength(1);
    expect(await runDue(at(2026, 12, 7, 11))).toBe(0); // first sight only counts
    expect(await runDue(at(2026, 12, 8))).toBe(1);
    expect(data().resets).toBe(1);
    expect(await call({ run: "resetDay", off: true })).toEqual([]);
    expect(await runDue(at(2026, 12, 9))).toBe(0);
  });
  it("a locked app's run waits, with no failure in the inbox, and runs once after the app is opened", async () => {
    install([{ run: "resetDay", at: "00:00" }]);
    await runDue(at(2026, 12, 7, 11)); // first sight only counts
    store.set("utopia:locks", '{"day":{}}');
    expect(await runDue(at(2026, 12, 8))).toBe(0);
    expect(await runDue(at(2026, 12, 9))).toBe(0);
    expect(library.inbox()).toEqual([]);
    store.delete("utopia:locks");
    expect(await runDue(at(2026, 12, 9, 1))).toBe(1);
    expect([data(), await runDue(at(2026, 12, 9, 2))]).toEqual([{ done: 0, resets: 1, code: "" }, 0]);
  });

  it("a workplace app's run that comes due before the phone's first unlock runs once after it; one its group closed is passed over", async () => {
    const { heardHere } = await import("@utopia/net/rules"), { takeRules } = await import("@utopia/net/manage"), { keygen, sign } = await import("@utopia/spec/sign"), boss = keygen(), was = { ...heardHere };
    const ask = (has: boolean, unsure: boolean) => void Object.assign(heardHere, { has: () => has, unsure: () => unsure });
    try {
      ask(true, false); install([{ run: "resetDay", at: "00:00" }]);
      store.set("utopia:wsIds", '["shop"]'); store.set("utopia:ws:shop", '{"id":"shop","apps":["day"]}');
      expect(takeRules(sign({ v: 1 as const, ws: "shop", wsName: "Shop", holds: ["day"], by: "Asha", to: "me", n: 1, group: "g", name: "Counter", limits: { scope: "workspace" as const } }, boss.secret), boss.key, "me")).toBe("");
      expect(await runDue(at(2026, 12, 7, 11))).toBe(0); // first sight only counts
      ask(false, true); expect(await runDue(at(2026, 12, 8))).toBe(0);
      ask(true, false); expect(await runDue(at(2026, 12, 8, 1))).toBe(1); expect(await runDue(at(2026, 12, 8, 2))).toBe(0);
      ask(false, false); expect(await runDue(at(2026, 12, 9))).toBe(0); // read, and nobody was asked: another phone
      ask(true, false); expect(await runDue(at(2026, 12, 9, 1))).toBe(0);
    } finally { Object.assign(heardHere, was); }
  });
  it("an app that isn't allowed yet doesn't run what it asked for", async () => {
    const { natives } = await import("@utopia/native/registry");
    install(undefined, ["background", "notify", "camera"], false);
    await natives.get("background")!.run!({ kind: "background", args: {}, a: { run: "resetDay" }, text: "", web: true, app: "day" });
    await runDue(at(2026, 12, 7, 11));
    expect(await runDue(at(2026, 12, 8))).toBe(0);
    expect(data().resets).toBe(0);
  });
});
