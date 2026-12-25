// @vitest-environment jsdom
// NOTE-android-rest, NOTE-reload-instant: each letter is kept at once; the page is saved when the typing rests; what was not saved when the app stopped is put in place as the page opens next.
import { act, cleanup, render } from "@testing-library/react";
import { forwardRef } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Block } from "@utopia/blocks/notion";

let say: (m: object) => void = () => undefined;
vi.doMock("react-native-webview", () => {
  const WebView = forwardRef(function Page({ onMessage }: { onMessage: (e: object) => void }) { say = (m) => onMessage({ nativeEvent: { data: JSON.stringify({ v: 1, ...m }) } }); return null; });
  return { WebView, default: WebView };
});
const { BlockEditor } = await import("@utopia/kit/components/doc/richEditor");
const { dropTyped, keepTyped, typedFor, typedIn, withTyped } = await import("@utopia/util/typed");
const { emitRemoved } = await import("@utopia/util/removed");
const { keepForms } = await import("@utopia/device/forms");
beforeEach(() => { vi.useFakeTimers(); localStorage.clear(); typedIn("notes"); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

const p = (id: string, s: string) => ({ object: "block", id, type: "paragraph", has_children: false, paragraph: { rich_text: [{ type: "text", text: { content: s }, plain_text: s }] } }) as unknown as Block;
const open = (value: Block[]) => { const saved: Block[][] = []; const v = render(<BlockEditor doc="n1" value={value} onChange={(b) => saved.push(b)} pages={[]} readOnly={false} />); act(() => say({ t: "ready" })); return { saved, close: v.unmount }; };
const type = (...s: Block[][]) => act(() => s.forEach((blocks) => say({ t: "change", blocks })));

it("stopped in the middle of a word: every letter is there when the note opens again", () => {
  const first = open([p("a", "Plan")]);
  type([p("a", "Plan"), p("b", "m")], [p("a", "Plan"), p("b", "mi")], [p("a", "Plan"), p("b", "milk")]);
  expect(first.saved).toEqual([]); // stopped here: no timer ran, nothing was closed
  const again = open([p("a", "Plan")]);
  expect(again.saved).toEqual([[p("a", "Plan"), p("b", "milk")]]);
  expect(typedFor("n1")).toBeNull();
});
it("saves once when the typing rests, and at the latest after a few seconds of typing without a rest", () => {
  const e = open([]);
  type([p("a", "h")], [p("a", "hi")]);
  act(() => void vi.advanceTimersByTime(600));
  expect(e.saved).toEqual([[p("a", "hi")]]);
  expect(typedFor("n1")).toBeNull();
  for (let i = 0; i < 30; i++) { type([p("a", `hi${"!".repeat(i + 1)}`)]); act(() => void vi.advanceTimersByTime(200)); }
  expect(e.saved.length).toBeGreaterThan(1);
});
it("leaving the note saves it", () => { const e = open([]); type([p("a", "hi")]); e.close(); expect(e.saved).toEqual([[p("a", "hi")]]); });
it("a locked app: nothing is written outside its sealed data, and each change is saved at once", () => {
  typedIn(null);
  const e = open([]);
  type([p("a", "secret")]);
  expect(JSON.stringify({ ...localStorage })).not.toContain("secret");
  expect(e.saved).toEqual([[p("a", "secret")]]);
});
it("the note changed on another device meanwhile: both texts stay", () => {
  const was = [p("a", "one"), p("b", "two")];
  keepTyped("n1", was, [p("a", "one"), p("b", "two typed")]);
  const got = withTyped([p("a", "one"), p("b", "two elsewhere")], typedFor("n1")!)!;
  expect(got.map((b) => (b as never as { paragraph: { rich_text: { plain_text: string }[] } }).paragraph.rich_text[0]!.plain_text)).toEqual(["one", "two elsewhere", "two typed"]);
  expect(new Set(got.map((b) => b.id)).size).toBe(3);
});
it("in the middle, at the start, taken away, already saved", () => {
  const abc = ["a", "b", "c"].map((x) => p(x, x)), put = (now: Block[], on = abc) => { keepTyped("n1", abc, now); return withTyped(on, typedFor("n1")!); };
  const mid = [abc[0]!, p("x", "new"), abc[1]!, abc[2]!], start = [p("x", "new"), ...abc], less = [abc[0]!, abc[2]!];
  expect(put(mid)).toEqual(mid);
  expect(put(start)).toEqual(start);
  expect(put(less)).toEqual(less);
  expect(put(mid, mid)).toBeNull();
  expect(put(less, less)).toBeNull();
});
it("belongs to its note and its app, and goes with the app", () => {
  keepTyped("n1", [], [p("a", "hi")]);
  expect(typedFor("n2")).toBeNull();
  typedIn("journal"); expect(typedFor("n1")).toBeNull();
  typedIn("notes"); expect(typedFor("n1")).not.toBeNull();
  emitRemoved("notes"); expect(typedFor("n1")).toBeNull();
  dropTyped();
});
it("the same note with its keys in another order (as a sync leaves it) is not another device's change: the text is there once", () => {
  keepTyped("n1", [p("a", "one")], [p("a", "one typed")]);
  const synced = Object.fromEntries(Object.entries(p("a", "one")).reverse()) as unknown as Block;
  expect(withTyped([synced], typedFor("n1")!)).toEqual([p("a", "one typed")]);
});
it("the list of half-filled forms is kept apart from the draft, and a draft an older Utopia left in its place does not stop a sync", () => {
  keepTyped("n1", [], [p("a", "hi")]);
  expect(keepForms({}, {}, undefined)).toEqual({}); // it reads its list: the draft is not in its place
  expect(typedFor("n1")).not.toBeNull();
  localStorage.setItem("utopia:typed", JSON.stringify({ app: "notes", doc: "n1" }));
  expect(keepForms({}, {}, undefined)).toEqual({});
});
it("on the web the save lands a moment later: the draft stays until then, so a reload in between loses nothing", () => {
  const waiting: (() => void)[] = [];
  vi.stubGlobal("navigator", { locks: { request: async (_: string, f: () => void) => void waiting.push(f) } });
  const e = open([]);
  type([p("a", "hi")]);
  act(() => void vi.advanceTimersByTime(600));
  expect(e.saved).toEqual([[p("a", "hi")]]);
  expect(typedFor("n1")).not.toBeNull(); // reloaded here: the store still holds the page as it was
  waiting.splice(0).forEach((landed) => landed());
  expect(typedFor("n1")).toBeNull();
  vi.unstubAllGlobals();
});
