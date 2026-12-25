// @vitest-environment jsdom
// A line typed and then "Back to notes" at once: the editor saves what still waited as its screen goes, after that screen stopped being the one on top. It must reach the data.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { forwardRef, useImperativeHandle } from "react";
import { afterEach, expect, it, vi } from "vitest";

let say: (m: object) => void = () => undefined, late: object | null = null;
vi.doMock("react-native-webview", async (orig) => { // the tests' one stub file stands for many packages: only the page is replaced
  const WebView = forwardRef(function Page({ onMessage }: { onMessage: (e: object) => void }, ref) {
    say = (m) => onMessage({ nativeEvent: { data: JSON.stringify({ v: 1, ...m }) } });
    // a slow phone: letters still inside the page reach the app only after a script sent in later has run
    useImperativeHandle(ref, () => ({ injectJavaScript: (js: string) => { if (js.includes('postMessage("flushed")')) setTimeout(() => (late && say(late), onMessage({ nativeEvent: { data: "flushed" } })), 5); } }));
    return null;
  });
  return { ...(await orig<object>()), WebView };
});
const PHONE = "../packages/kit/components/doc/editorHtml.ts"; vi.doMock("../packages/kit/components/doc/editorHtml", () => import(PHONE)); // the phone's own file: tests resolve the web one first, which has nothing to wait for
const { AppView } = await import("@utopia/core/AppView");
const { AppRuntime } = await import("@utopia/runtime/runtime");
const { parsePackage } = await import("@utopia/runtime/package");
const { typedIn, typedFor } = await import("@utopia/util/typed");
await import("@utopia/kit/components/doc/richEditor");
afterEach(cleanup);

const p = (id: string, s: string) => ({ object: "block", id, type: "paragraph", has_children: false, paragraph: { rich_text: [{ type: "text", text: { content: s }, plain_text: s }] } });

it("a line typed just before Back to notes is saved", async () => {
  typedIn("notes");
  let saved: { pages?: { id: string; body?: string; children?: unknown[] }[] } = {};
  const rt = new AppRuntime(parsePackage(JSON.parse(readFileSync("apps/notes.utopia.json", "utf8"))), { pages: [{ id: "n1", title: "Plan", tags: [], children: [p("a", "first")] }] } as never, { save: (d) => void (saved = structuredClone(d) as never), native: async () => undefined });
  render(<AppView runtime={rt} />);
  await act(async () => void (await rt.onAction({ version: "v1.0", action: { name: "open", surfaceId: "home", sourceComponentId: "root", context: { id: "n1" } } } as never)));
  await act(async () => void (await new Promise((ok) => setTimeout(ok, 50))));
  act(() => say({ t: "ready" }));
  act(() => say({ t: "change", blocks: [p("a", "first"), p("b", "second line")] }));
  await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Back to notes" })));
  await act(async () => void (await new Promise((ok) => setTimeout(ok, 50))));
  expect(screen.queryByRole("button", { name: "Back to notes" })).toBeNull();
  expect(saved.pages![0]!.children).toHaveLength(2);
  expect(saved.pages![0]!.body).toContain("second line");
  expect(typedFor("n1:0")).toBeNull();
});

it("letters still inside the editor page when Back to notes is pressed are saved", async () => {
  typedIn("notes");
  let saved: { pages?: { body?: string }[] } = {};
  const rt = new AppRuntime(parsePackage(JSON.parse(readFileSync("apps/notes.utopia.json", "utf8"))), { pages: [{ id: "n1", title: "Plan", tags: [], children: [p("a", "first")] }] } as never, { save: (d) => void (saved = structuredClone(d) as never), native: async () => undefined });
  render(<AppView runtime={rt} />);
  await act(async () => void (await rt.onAction({ version: "v1.0", action: { name: "open", surfaceId: "home", sourceComponentId: "root", context: { id: "n1" } } } as never)));
  await act(async () => void (await new Promise((ok) => setTimeout(ok, 50))));
  act(() => say({ t: "ready" }));
  late = { t: "change", blocks: [p("a", "first"), p("b", "still in the page")] };
  await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Back to notes" })));
  await act(async () => void (await new Promise((ok) => setTimeout(ok, 100))));
  late = null;
  expect(screen.queryByRole("button", { name: "Back to notes" })).toBeNull();
  expect(saved.pages![0]!.body).toContain("still in the page");
});

it("a line typed just before the app's page is left (browser Back) is saved", async () => {
  typedIn("notes");
  let saved: { pages?: { id: string; body?: string; children?: unknown[] }[] } = {};
  const rt = new AppRuntime(parsePackage(JSON.parse(readFileSync("apps/notes.utopia.json", "utf8"))), { pages: [{ id: "n1", title: "Plan", tags: [], children: [p("a", "first")] }] } as never, { save: (d) => void (saved = structuredClone(d) as never), native: async () => undefined });
  const view = render(<AppView runtime={rt} />);
  await act(async () => void (await rt.onAction({ version: "v1.0", action: { name: "open", surfaceId: "home", sourceComponentId: "root", context: { id: "n1" } } } as never)));
  await act(async () => void (await new Promise((ok) => setTimeout(ok, 50))));
  act(() => say({ t: "ready" }));
  act(() => say({ t: "change", blocks: [p("a", "first"), p("b", "second line")] }));
  act(() => view.unmount());
  expect(saved.pages![0]!.children).toHaveLength(2);
});
