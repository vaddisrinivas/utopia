// @vitest-environment jsdom
// SC5 acceptance (ADR 0067, 0077, 0078): Media studio is a showcase app in six families (simple, ai, glance, shared; the workspace app is the pro one). What a person can do when it is done:
// take or import a photo, a video or a sound and see it in the library; edit it (filter, crop, trim marks, caption, read its text); make a collage; export and share; find by words; the demo plays.
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import Ajv2020 from "ajv/dist/2020";
import { readFileSync, statSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { AppView } from "../src/renderer/AppView";
import { Replay } from "../src/renderer/Replay";
import { frames, type DemoTrack } from "../src/shell/demoTrack";
import { REDUCE_MOTION_KEY } from "../src/renderer/theme";
import { check, lint, parsePackage, surfaces } from "../packages/runtime/package";
import { AppRuntime } from "../packages/runtime/runtime";
import { compile } from "../scripts/lib/catalog";
import { fakeDevice } from "./fakeDevice";

afterEach(() => { cleanup(); localStorage.clear(); });
const IDS = ["media-studio", ...["simple", "ai", "glance", "shared"].map((f) => `media-studio-${f}`)];
const file = (id: string) => JSON.parse(readFileSync(`apps/${id}.utopia.json`, "utf8"));
const demo = (id: string) => JSON.parse(readFileSync(`apps/demos/${id}.demo.json`, "utf8")) as DemoTrack;
const pkg = (id: string) => parsePackage(file(id));
type D = Record<string, any>;
/** A runtime on a phone stand-in that answers the media natives the way the device does. */
const open = (id = "media-studio", answers: Record<string, unknown> = {}) => {
  const p = pkg(id), dev = fakeDevice(p.utopia.permissions, p.utopia.hosts, {}, p.utopia.connectors), toasts: string[] = [];
  const results: Record<string, unknown> = { pickVideo: "file:///v.mp4", ocr: "Happy Birthday Asha", mediaSearch: [{ id: "m4", score: 2 }], picture: "data:image/png;base64,iVBOR", savePhoto: "saved", ...answers };
  const native = async (kind: string, args: unknown) => (kind in results ? (dev.native(kind, args).catch(() => undefined), results[kind]) : dev.native(kind, args));
  const rt = new AppRuntime(p, undefined, { toast: (m) => toasts.push(m), ask: async () => "Golden light on the bay", native: native as never });
  return { rt, toasts, dev, data: () => rt.data as D };
};
const run = async (rt: AppRuntime, action: string, context: D = {}) => { await rt.onAction({ action: { name: action, context } } as never); await new Promise((r) => setTimeout(r, 0)); };

async function walk(id: string) {
  const p = pkg(id), toasts: string[] = [];
  const rt = new AppRuntime(p, undefined, { toast: (m) => toasts.push(m), ask: async () => "AI says hi", native: fakeDevice(p.utopia.permissions, p.utopia.hosts, {}, p.utopia.connectors).native });
  const view = render(<AppView runtime={rt} />);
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
      expect(lint(compile(file(id))).filter((w) => /unknown key|unknown category|has no "|no op needs it/.test(w)), id).toEqual([]);
    }
  });
  it.each(IDS)("%s: every screen renders and every button works", async (id) => expect(await walk(id)).toBeGreaterThan(2), 120_000);
  it("the first screen is light and the files are small", () => {
    for (const id of IDS) {
      const home = (file(id).messages as D[])[0].createSurface;
      expect(home.surfaceId).toBe("home");
      expect(home.components.length, id).toBeLessThanOrEqual(90);
      expect(statSync(`apps/${id}.utopia.json`).size / 1024, `${id} KB`).toBeLessThanOrEqual(80);
    }
  });
});

describe("what a person can do", () => {
  it("takes a photo, records a clip and a sound, and imports a file: each lands in the library", async () => {
    const { rt, data } = open("media-studio", { pickImage: "file:///p.jpg", record: "file:///r.m4a", pickFile: { name: "song.mp3", size: 9, uri: "file:///song.mp3" } });
    const n = data().media.length;
    await run(rt, "add_photo"); await run(rt, "add_video"); await run(rt, "add_file");
    expect(data().media.length).toBe(n + 3);
    expect(data().media.slice(0, 3).map((m: D) => m.kind).sort()).toEqual(["Audio", "Photo", "Video"]);
    expect(rt.failures).toEqual([]);
  });
  it("records: the first press starts, the second saves a sound in the Voice album", async () => {
    const first = open("media-studio", { record: "recording" });
    await run(first.rt, "rec");
    expect(first.data().ui.rec).toBe(true);
    const again = open("media-studio", { record: "file:///r.m4a" });
    again.rt.write("/ui/rec", true);
    await run(again.rt, "rec");
    expect(again.data().ui.rec).toBe(false);
    expect(again.data().media[0]).toMatchObject({ kind: "Audio", album: "Voice", uri: "file:///r.m4a" });
  });
  it("opens a photo, sets filter, crop, trim marks and album, and saves them", async () => {
    const { rt, data } = open();
    await run(rt, "open", { id: "m3" });
    expect(data().ed).toMatchObject({ name: "Park walk", filterSel: ["None"], cropSel: ["Square"] });
    expect(data().view.ed.box).toMatchObject({ w: 300, h: 300 });
    rt.write("/ed/filterSel", ["Mono"]); rt.write("/ed/cropSel", ["16:9"]); rt.write("/ed/albumSel", ["Family"]); rt.write("/ed/caption", "Sunny");
    expect(data().view.ed.box).toMatchObject({ w: 300, h: 169 });
    expect(data().view.ed.tint).toBe("#80808099");
    await run(rt, "save_item");
    expect(data().media.find((m: D) => m.id === "m3")).toMatchObject({ filter: "Mono", crop: "16:9", caption: "Sunny", album: "Family" });
  });
  it("a video gets trim marks bounded by its length; a photo does not show a player", async () => {
    const { rt, data } = open();
    await run(rt, "open", { id: "m6" });
    expect(data().view.ed.vurl).toContain("flower.mp4");
    expect(data().view.ed.max).toBe(20);
    await run(rt, "open", { id: "m1" });
    expect(data().view.ed.vurl).toBe("");
  });
  it("suggests a caption with the AI, says one, and reads the text in a photo on the device", async () => {
    const { rt, data } = open("media-studio", { dictate: "Boats at dawn" });
    await run(rt, "open", { id: "m2" });
    await run(rt, "caption_ai"); expect(data().ed.caption).toBe("Golden light on the bay");
    await run(rt, "caption_say"); expect(data().ed.caption).toBe("Boats at dawn");
    await run(rt, "read_text"); expect(data().ed.text).toBe("Happy Birthday Asha");
    expect(rt.failures).toEqual([]);
  });
  it("exports an edited copy to Photos (a drawn picture), or shares the original when it is not an inline picture", async () => {
    const a = open();
    await run(a.rt, "open", { id: "m4" });
    await run(a.rt, "export_item");
    expect(a.dev.calls.map((c) => c[0])).toEqual(expect.arrayContaining(["picture", "savePhoto"]));
    const b = open();
    await run(b.rt, "open", { id: "m7" });
    await run(b.rt, "export_item");
    expect(b.dev.calls.map((c) => c[0])).toContain("shareFile");
    await run(b.rt, "play_item"); await run(b.rt, "to_photos"); await run(b.rt, "share_item");
    expect(b.dev.calls.map((c) => c[0])).toEqual(expect.arrayContaining(["play", "savePhoto", "shareFile"]));
  });
  it("makes a collage from four photos in each layout, saves it, exports and shares it", async () => {
    const { rt, data, dev } = open("media-studio", { pickImage: "data:image/png;base64,AAA" });
    for (const s of ["a", "b", "c", "d"]) await run(rt, `pick_${s}`);
    expect(data().ui.cl).toMatchObject({ a: expect.any(String), d: expect.any(String) });
    for (const layout of ["Grid", "Strip", "Hero"]) { rt.write("/ui/cl/layout", [layout]); await run(rt, "collage_export"); }
    await run(rt, "collage_share");
    rt.write("/ui/cl/name", "Trip"); await run(rt, "collage_save");
    expect(data().collages[0]).toMatchObject({ name: "Trip", layout: "Hero" });
    expect(dev.calls.filter((c) => c[0] === "picture").length).toBe(4);
    expect(rt.failures).toEqual([]);
  });
  it("finds a photo by the words in its caption or its text, on the device", async () => {
    const { rt, data } = open();
    rt.write("/ui/fq", "birthday");
    await run(rt, "find");
    expect(data().view.hit.name).toBe("Birthday card");
  });
  it("filters the library by album and by words; counts follow", async () => {
    const { rt, data } = open();
    expect(data().view.list.length).toBe(8);
    rt.write("/ui/f", ["Voice"]);
    expect(data().view.list.map((m: D) => m.name)).toEqual(["Roar memo"]);
    rt.write("/ui/f", []); rt.write("/ui/q", "harbour");
    expect(data().view.list.length).toBe(1);
    expect(data().view).toMatchObject({ photos: 6, videos: 1, audio: 1, favs: 2 });
  });
  it("adds and removes an album; deletes an item", async () => {
    const { rt, data } = open();
    rt.write("/ui/an", "Pets"); await run(rt, "album_add");
    expect(data().albums.at(-1).name).toBe("Pets");
    await run(rt, "album_drop", { id: data().albums.at(-1).id });
    expect(data().albums.some((a: D) => a.name === "Pets")).toBe(false);
    await run(rt, "open", { id: "m5" }); await run(rt, "delete_item");
    expect(data().media.some((m: D) => m.id === "m5")).toBe(false);
  });
  it("the family members hold the studio's data, the shared one is live, the assistant takes one box", async () => {
    const base = file("media-studio").messages[0].createSurface.dataModel;
    for (const f of ["simple", "ai", "glance", "shared"]) expect(file(`media-studio-${f}`).messages[0].createSurface.dataModel.media.slice(0, 3)).toEqual(base.media.slice(0, 3));
    expect(file("media-studio-shared").utopia.data.shares).toEqual(expect.arrayContaining(["media"]));
    const ai = open("media-studio-ai");
    ai.rt.write("/ui/say", "birthday card"); await run(ai.rt, "find_say"); await run(ai.rt, "ask_say");
    expect(ai.data().view.hit.name).toBe("Birthday card");
    expect(ai.data().ui.answer).toBe("Golden light on the bay");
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
  it("the studio demo plays through in reduced motion over the real app", async () => {
    localStorage.setItem(REDUCE_MOTION_KEY, "on");
    const t = demo("media-studio"), n = frames(t, true).length;
    let done = 0;
    const { getByText } = render(<Replay pkg={pkg("media-studio")} track={t} onDone={() => done++} />);
    for (let i = 1; i < n; i++) await act(async () => void fireEvent.click(getByText("Next")));
    await act(async () => void fireEvent.click(getByText("Done")));
    expect(done).toBe(1);
  }, 60_000);
});
