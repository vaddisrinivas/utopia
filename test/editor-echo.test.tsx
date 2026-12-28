// @vitest-environment jsdom
// The block editor's page tells the app each change; the app draws it a moment later, when more may be typed. That late draw must not go back into the page as if someone else had written it.
import { act, cleanup, render } from "@testing-library/react";
import { forwardRef, useImperativeHandle } from "react";
import { AppState } from "react-native";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Block } from "@utopia/blocks/notion";

let say: (m: object) => void = () => undefined;
const told: { t: string; blocks?: Block[] }[] = [];
vi.doMock("react-native-webview", () => {
  const WebView = forwardRef(function Page({ onMessage }: { onMessage: (e: object) => void }, ref) {
    say = (m) => onMessage({ nativeEvent: { data: JSON.stringify({ v: 1, ...m }) } });
    useImperativeHandle(ref, () => ({ injectJavaScript: (js: string) => void told.push(JSON.parse(/\{data:(.*)\}\)\);true$/.exec(js)![1]!)) }));
    return null;
  });
  return { WebView, default: WebView };
});
const { caret } = await import("@utopia/util/typed");
const { BlockEditor } = await import("@utopia/kit/components/doc/richEditor");
beforeEach(() => void vi.useFakeTimers());
afterEach(() => { cleanup(); vi.useRealTimers(); });

const text = (s: string) => [{ object: "block", id: "1", type: "paragraph", has_children: false, paragraph: { rich_text: [{ type: "text", text: { content: s }, plain_text: s }] } }] as unknown as Block[];
const open = (start: string) => {
  const heard: Block[][] = [], ui = (value: Block[]) => <BlockEditor value={value} onChange={(b) => heard.push(b)} pages={[]} readOnly={false} />;
  const view = render(ui(text(start)));
  act(() => say({ t: "ready" }));
  told.length = 0;
  const burst = (...all: string[]) => act(() => all.forEach((s) => say({ t: "change", blocks: text(s) }))); // faster than the app saves
  return { heard, view, ui, burst, close: view.unmount, type: (s: string) => (burst(s), act(() => void vi.runAllTimers())), late: (i: number) => view.rerender(ui(structuredClone(heard[i]!))), draw: (s: string) => view.rerender(ui(text(s))), draws: (b: Block[]) => view.rerender(ui(b)), sets: () => told.filter((m) => m.t === "set").map((m) => m.blocks) };
};

it("a late draw of what was typed is not sent back over newer text", () => {
  const e = open("");
  for (const s of ["b", "bo", "bod"]) e.type(s);
  for (const i of [0, 1, 2]) e.late(i);
  expect(e.heard).toEqual(["b", "bo", "bod"].map(text));
  expect(e.sets()).toEqual([]);
});
it("typed, deleted and typed again: each late draw is still its own", () => {
  const e = open("");
  for (const s of ["a", "", "a", "ab"]) e.type(s);
  for (const i of [0, 1, 2, 3]) e.late(i);
  expect(e.sets()).toEqual([]);
});
it("the same draw twice, and the first empty one late: still not someone else's", () => {
  const e = open("");
  e.type("b");
  e.draw(""); // drawn again for another reason, before "b" arrived
  e.late(0);
  e.type("bo");
  e.late(0); // a computed value changed: the same text, a new object
  e.late(1);
  e.late(1);
  expect(e.sets()).toEqual([]);
});
it("what someone else wrote is shown, also when it is what the text was before", () => {
  const e = open("");
  for (const s of ["b", "bo"]) e.type(s);
  e.late(1); // the draw of "b" was skipped
  e.late(0); // undone from outside
  e.draw("from another device");
  expect(e.sets()).toEqual([text("b"), text("from another device")]);
});
it("typed faster than a save takes: the first and the newest text are saved, not every letter between", () => {
  const e = open("");
  e.burst("b", "bo", "bod", "body");
  expect(e.heard).toEqual([text("b")]);
  act(() => void vi.runAllTimers());
  expect(e.heard).toEqual([text("b"), text("body")]);
  e.late(0);
  e.late(1);
  expect(e.sets()).toEqual([]);
});
it("left right after typing: the newest text is saved on the way out", () => {
  const e = open("");
  e.burst("b", "bo", "body");
  e.close();
  expect(e.heard.at(-1)).toEqual(text("body"));
});
it("the app goes out of sight right after typing (Android stops timers there): the newest text is saved", () => {
  const on = vi.spyOn(AppState, "addEventListener"), e = open("");
  e.burst("b", "bo", "body");
  act(() => on.mock.calls.filter(([k]) => k === "change").forEach(([, f]) => (f as (s: string) => void)("background")));
  expect(e.heard.at(-1)).toEqual(text("body"));
});
it("letters that arrive after the app went out of sight are saved as they come", () => {
  const e = open("");
  e.burst("b");
  const state = vi.spyOn(AppState, "currentState", "get").mockReturnValue("background");
  e.burst("bo", "bod");
  expect(e.heard.at(-1)).toEqual(text("bod"));
  state.mockRestore();
});
it("another device writes the same block while typed text waits: both are kept", () => {
  const e = open("");
  e.burst("b", "bo", "body");
  e.draw("from another device");
  expect(e.heard.at(-1)).toEqual([text("from another device")[0], { ...text("body")[0], id: expect.not.stringMatching(/^1$/) }]);
});
it("the same block and others at once: nothing the other device wrote is lost", () => {
  const e = open(""), more = { ...text("a new line")[0]!, id: "9" };
  e.burst("b", "bo", "body");
  e.view.rerender(e.ui([text("theirs")[0]!, more])); act(() => void vi.runAllTimers());
  expect(e.heard.at(-1)!.map((b) => (b as { paragraph: { rich_text: { plain_text: string }[] } }).paragraph.rich_text[0]!.plain_text)).toEqual(["theirs", "body", "a new line"]);
});
it("another device writes in another block while typed text waits: both are saved and shown", () => {
  const two = (a: string, b: string) => [...text(a), { ...text(b)[0]!, id: "2" }] as Block[], heard: Block[][] = [];
  const ui = (value: Block[]) => <BlockEditor value={value} onChange={(b) => heard.push(b)} pages={[]} readOnly={false} />, view = render(ui(two("", "old")));
  act(() => say({ t: "ready" }));
  told.length = 0;
  act(() => { say({ t: "change", blocks: two("b", "old") }); say({ t: "change", blocks: two("body", "old") }); });
  view.rerender(ui([heard[0]![0]!, two("", "theirs")[1]!])); act(() => void vi.runAllTimers());
  expect(heard.at(-1)).toEqual(two("body", "theirs"));
});
it("says when someone is in the text, and forgets it when the page closes", () => {
  const e = open(""), at = (on: boolean) => act(() => say({ t: "caret", on }));
  at(true); expect(caret.on).toBe(true);
  at(false); expect(caret.on).toBe(false);
  at(true); e.close(); expect(caret.on).toBe(false);
});
it("our own text back from a sync, its keys in another order: nothing goes into the page, or its caret would jump to the end", () => {
  const e = open(""), turned = (v: unknown): unknown => (Array.isArray(v) ? v.map(turned) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).reverse().map(([k, x]) => [k, turned(x)])) : v);
  e.type("b"); e.type("bo");
  for (const x of ["b", "bo"]) e.draws(turned(text(x)) as Block[]); // the first is late
  expect(e.sets()).toEqual([]);
});
