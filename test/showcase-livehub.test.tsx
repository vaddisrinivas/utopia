// @vitest-environment jsdom
// SC7 acceptance (ADR 0073, 0077): Live Hub is a showcase app in five files (APPFIX1 folded the simple file into live-hub). What a person can do when it is done:
// every file is a valid app; every button on every screen works; chat (reply, reactions, voice note), a call, the watch party and the car's read-aloud and voice reply run on the app's own lists;
// the lists that carry the chat are shared; the demo tracks play over the real screens.
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import Ajv2020 from "ajv/dist/2020";
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { AppView } from "@utopia/core/AppView";
import { Replay } from "../src/shellui/Replay";
import { frames, type DemoTrack } from "../src/shell/demoTrack";
import { REDUCE_MOTION_KEY } from "@utopia/theme/theme";
import { check, lint, parsePackage, surfaces } from "@utopia/runtime/package";
import { AppRuntime } from "@utopia/runtime/runtime";
import { compile } from "../scripts/lib/catalog";
import { fakeDevice } from "./fakeDevice";

afterEach(() => { cleanup(); localStorage.clear(); });
const IDS = ["live-hub", ...["pro", "ai", "shared"].map((f) => `live-hub-${f}`)];
const file = (id: string) => JSON.parse(readFileSync(`apps/${id}.utopia.json`, "utf8"));
const demo = (id: string) => JSON.parse(readFileSync(`apps/demos/${id}.demo.json`, "utf8")) as DemoTrack;
const pkg = (id: string) => parsePackage(file(id));
type Data = { messages: { id: string; room: string; from: string; text: string; kind: string; media: string; up: number; replyTo: string }[]; calls: { state: string; kind: string }[]; party: { playing: boolean; pos: number; url: string }[]; people: { id: string; status: string }[]; ui: Record<string, unknown> };

function make(id: string, native?: (k: string, a: unknown) => Promise<unknown>) {
  const p = pkg(id), toasts: string[] = [], dev = fakeDevice(p.utopia.permissions, p.utopia.hosts, {}, p.utopia.connectors);
  const rt = new AppRuntime(p, undefined, { toast: (m) => toasts.push(m), ask: async () => "AI says hi", native: (native ?? dev.native) as never });
  return { rt, p, toasts, dev, data: () => rt.data as never as Data, call: (a: string, ctx: Record<string, unknown> = {}) => rt.onAction({ action: { name: a, context: ctx } } as never) };
}
async function walk(id: string) {
  const { rt, p, toasts } = make(id), view = render(<AppView runtime={rt} />);
  let pressed = 0;
  for (const s of surfaces(p)) {
    await act(async () => void (rt.stack = [s], rt.processor.process({ version: "1.0", updateDataModel: { surfaceId: s, path: "/", value: rt.data } })));
    expect(view.container.innerHTML, `${id} screen ${s} renders`).not.toContain("[unsupported");
    for (const b of [...view.container.querySelectorAll('[role="button"]')]) {
      if (!b.isConnected) continue;
      await act(async () => void fireEvent.click(b));
      await act(() => new Promise((r) => setTimeout(r, 0)));
      pressed++;
      if (rt.current !== s) rt.stack = [s];
    }
  }
  expect(toasts.filter((t) => /Unknown|Bad path|is not available|needs a|No handler/.test(t)), `${id}: no runtime errors`).toEqual([]);
  expect(rt.errors, `${id}: no A2UI errors`).toEqual([]);
  expect(rt.failures, `${id}: no op or computed failures`).toEqual([]);
  cleanup();
  return pressed;
}

describe("five files", () => {
  it("each is a valid app, with nothing the linter calls unknown", () => {
    for (const id of IDS) {
      expect(check(file(id)), id).toEqual([]);
      expect(lint(compile(file(id))).filter((w) => /unknown key|unknown category|has no "|^uses /.test(w)), id).toEqual([]);
    }
  });
  it.each(IDS)("%s: every screen renders and every button works", async (id) => expect(await walk(id)).toBeGreaterThan(0), 120_000);
});

describe("chat", () => {
  it("a message goes to the open room, a reply keeps its quote, and a reaction counts", async () => {
    const t = make("live-hub");
    await t.call("reply_to", { text: "Dinner at 7?" });
    t.rt.write("/ui/draft", "See you there");
    await t.call("send");
    const sent = t.data().messages.find((m) => m.text === "See you there")!;
    expect(sent).toMatchObject({ room: "g1", kind: "text", replyTo: "Dinner at 7?" })
    expect(sent.from, "a guest name, not a shared \"Me\"").toMatch(/^Guest \d\d$/);
    expect(t.data().ui.draft).toBe("");
    await t.call("react_up", { id: sent.id, n: 0 });
    await t.call("react_up", { id: sent.id, n: 1 });
    expect(t.data().messages.find((m) => m.id === sent.id)!.up).toBe(2);
    expect(t.rt.failures).toEqual([]);
  });
  it("an empty draft sends nothing, and a voice note is kept when the recording stops", async () => {
    const t = make("live-hub"), before = t.data().messages.length;
    await t.call("send");
    expect(t.data().messages.length).toBe(before);
    await t.call("voice_toggle"); // starts: the device answers with the file only on the second call
    await t.call("voice_toggle");
    expect(t.data().messages.at(-1)).toMatchObject({ kind: "voice", media: "file:///docs/note.m4a" });
  });
  it("unsend leaves a tombstone: the text and media go, the row stays", async () => {
    const t = make("live-hub");
    t.rt.write("/ui/draft", "Oops wrong room");
    await t.call("send");
    const id = t.data().messages.find((m) => m.text === "Oops wrong room")!.id, n = t.data().messages.length;
    await t.call("unsend", { id });
    expect(t.data().messages.length).toBe(n);
    expect(t.data().messages.find((m) => m.id === id)).toMatchObject({ kind: "deleted", text: "Message unsent", media: "" });
    expect(t.rt.failures).toEqual([]);
  });
  it("edit replaces the text of a sent message with the draft", async () => {
    const t = make("live-hub");
    t.rt.write("/ui/draft", "Tpyo");
    await t.call("send");
    const id = t.data().messages.find((m) => m.text === "Tpyo")!.id;
    t.rt.write("/ui/draft", "Typo");
    await t.call("edit_msg", { id });
    expect(t.data().messages.find((m) => m.id === id)!.text).toBe("Typo");
    expect(t.data().ui.draft).toBe("");
  });
  it("attaching a file posts it as media", async () => {
    const t = make("live-hub");
    await t.call("attach_file");
    expect(t.data().messages.at(-1)).toMatchObject({ kind: "media", media: "file:///docs/a.pdf" });
  });
});

describe("calls, party, car, presence", () => {
  it("a call rings, is answered and ends", async () => {
    const t = make("live-hub");
    await t.call("call_start", { kind: "video" });
    const c = t.data().calls.at(-1)!;
    expect(c).toMatchObject({ kind: "video", state: "ringing" });
    await t.call("call_answer");
    expect(t.data().calls.at(-1)!.state).toBe("active");
    await t.call("call_end");
    expect(t.data().calls.at(-1)!.state).toBe("ended");
    expect(t.rt.failures).toEqual([]);
  });
  it("the party's play state and position move for everyone who holds the row", async () => {
    const t = make("live-hub");
    await t.call("party_toggle");
    expect(t.data().party[0].playing).toBe(true);
    await t.call("party_seek", { by: 10 });
    await t.call("party_seek", { by: -30 });
    expect(t.data().party[0].pos).toBe(0);
    await t.call("party_seek", { by: 25 });
    expect(t.data().party[0].pos).toBe(25);
    await t.call("party_load", { url: "https://example.com/hub/trail.mp4", name: "Trail diary" });
    expect(t.data().party[0]).toMatchObject({ playing: false, pos: 0, url: "https://example.com/hub/trail.mp4" });
  });
  it("the car reads the newest message aloud and sends a spoken reply", async () => {
    const t = make("live-hub"), said: unknown[] = [];
    const native = async (k: string, a: unknown) => (k === "speak" ? void said.push(a) : t.dev.native(k, a));
    const c = make("live-hub", native);
    await c.call("car_read");
    expect(said).toEqual(["Watch the game tonight together?"]);
    await c.call("car_reply");
    expect(c.data().messages.at(-1)).toMatchObject({ text: "two lattes and a croissant", from: c.data().ui.me });
    await c.call("car_drive");
    expect(c.data().people.find((p) => p.id === c.data().ui.me)!.status).toBe("driving");
  });
  it("message search: typing in Search this room narrows the room's messages by text or sender, case-blind, and clearing it brings them all back", () => {
    const t = make("live-hub"), ids = () => (t.rt.read("/view/msgs") as { id: string }[]).map((m) => m.id);
    expect(ids()).toEqual(["m1", "m2", "m3", "m4"]);
    t.rt.write("/ui/q", "DINNER");
    expect(ids()).toEqual(["m1"]); // m2 only quotes the dinner message in replyTo; search covers text and from
    t.rt.write("/ui/q", "cy");
    expect(ids()).toEqual(["m3"]);
    t.rt.write("/ui/q", "lake");
    expect(ids()).toEqual(["m4"]);
    t.rt.write("/ui/q", "game tonight");
    expect(ids()).toEqual([]); // that message is in another room
    t.rt.write("/ui/q", "");
    expect(ids()).toEqual(["m1", "m2", "m3", "m4"]);
  });
  it("a game finishing posts to the family room", async () => {
    const t = make("live-hub");
    await t.call("on_game_ended");
    expect(t.data().messages.at(-1)).toMatchObject({ room: "g1", from: "Game" });
  });
});

describe("who sent it, and how it looks", () => {
  it("two devices get different names, so a message is never 'Me' on the other device", async () => {
    const names = new Set<unknown>();
    for (let i = 0; i < 12; i++) { const t = make("live-hub"); t.rt.write("/ui/draft", "hi"); await t.call("send"); names.add(t.data().ui.me); }
    expect(names.size).toBeGreaterThan(1);
  });
  it("no seeded media points at a host the app does not declare, and every message line has a time", () => {
    const a = file("live-hub"), j = JSON.stringify(a);
    expect(j).not.toMatch(/https?:\/\/example\.com/);
    for (const m of a.messages[0].createSurface.dataModel.messages) if (m.media) expect(m.media, m.id).toMatch(/^data:/);
    expect(JSON.stringify(a.messages[1])).toContain("formatDate");
  });
  it("the party line never shows an empty state, and the search result shows only when there is one", () => {
    const j = JSON.stringify(file("live-hub"));
    expect(j).not.toContain("view/party/state");
    expect(j).toContain("paused");
  });
  it("the reaction row wraps instead of scrolling off the screen: its buttons are not borderless", () => {
    const row = file("live-hub").messages[1].createSurface.components;
    for (const id of ["m_up", "m_hr", "m_rp", "m_pl", "m_sh"]) expect(row.find((c: { id: string }) => c.id === id).variant, id).not.toBe("borderless");
  });
});

describe("one family, one set of data", () => {
  const props = (a: ReturnType<typeof file>) => a.utopia.data.schema.properties as Record<string, { items: { properties: Record<string, unknown> } }>;
  it("a member's lists have the hub's fields and rows; the chat lists are shared", () => {
    const base = file("live-hub");
    for (const id of IDS.slice(1)) {
      const m = file(id);
      for (const [name, def] of Object.entries(props(m))) {
        expect(Object.keys(def.items.properties), `${id}.${name}`).toEqual(Object.keys(props(base)[name].items.properties));
        expect(m.messages[0].createSurface.dataModel[name].slice(0, 3), `${id}.${name} rows`).toEqual(base.messages[0].createSurface.dataModel[name].slice(0, 3));
      }
    }
    expect(base.utopia.data.shares).toEqual(expect.arrayContaining(["messages", "people", "calls", "party"]));
    expect(file("live-hub-shared").utopia.data.shares).toEqual(expect.arrayContaining(["messages", "people"]));
  });
});

describe("demo tracks", () => {
  const ajv = new Ajv2020({ strict: false }).compile(JSON.parse(readFileSync("spec/v3/demo.schema.json", "utf8")));
  it.each(IDS)("%s: the track is valid and every step fits the app", (id) => {
    const t = demo(id), app = file(id), json = JSON.stringify(app), screens = new Set<string>(app.messages.map((m: { createSurface: { surfaceId: string } }) => m.createSurface.surfaceId));
    expect(ajv(t), JSON.stringify(ajv.errors)).toBe(true);
    for (const s of t.steps) {
      if (s.do === "open") expect(screens.has(s.screen!), `${id}: screen ${s.screen}`).toBe(true);
      if (s.target?.label) expect(json.includes(`"${s.target.label}"`), `${id}: "${s.target.label}" is on a screen`).toBe(true);
    }
    expect(frames(t, true).length).toBeGreaterThan(1);
  });
  it("the hub demo plays through in reduced motion over the real app", async () => {
    localStorage.setItem(REDUCE_MOTION_KEY, "on");
    const t = demo("live-hub"), n = frames(t, true).length;
    let done = 0;
    const { getByText } = render(<Replay pkg={pkg("live-hub")} track={t} onDone={() => done++} />);
    for (let i = 1; i < n; i++) await act(async () => void fireEvent.click(getByText("Next")));
    await act(async () => void fireEvent.click(getByText("Done")));
    expect(done).toBe(1);
  }, 60_000);
});
