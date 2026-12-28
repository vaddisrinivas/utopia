// @vitest-environment jsdom
// A database cell saves when it is left. Leaving the screen with it still open (the browser's or the phone's Back) takes it away without that, so it saves then.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

const { Cell } = await import("@utopia/kit/components/doc/cells");
afterEach(cleanup);

const page = { object: "page", id: "r", properties: { Name: { type: "rich_text", rich_text: [{ type: "text", text: { content: "old" }, plain_text: "old" }] } } };
const open = () => {
  const set = vi.fn(), view = render(<Cell schema={{ name: "Name", type: "rich_text" } as never} page={page as never} set={set} pick={() => undefined} />);
  act(() => void fireEvent.click(screen.getByRole("button", { name: "Name: old" })));
  return { set, view, box: screen.getByRole("textbox") };
};

it("taken away while being typed in: what was typed is saved", () => {
  const e = open();
  act(() => void fireEvent.change(e.box, { target: { value: "new words" } }));
  expect(e.set).not.toHaveBeenCalled();
  e.view.unmount();
  expect(e.set.mock.calls).toEqual([["new words"]]);
});
it("left the usual way: saved once; opened and not typed in: nothing is saved", () => {
  const e = open();
  act(() => void fireEvent.change(e.box, { target: { value: "new words" } }));
  act(() => void fireEvent.blur(e.box));
  e.view.unmount();
  expect(e.set.mock.calls).toEqual([["new words"]]);
  cleanup();
  const f = open();
  f.view.unmount();
  expect(f.set).not.toHaveBeenCalled();
});
it("a blur that says nothing of the text (Android) still saves what was typed", () => {
  const e = open();
  act(() => void fireEvent.change(e.box, { target: { value: "new words" } }));
  (e.box as HTMLInputElement).value = "old";
  act(() => void fireEvent.blur(e.box));
  expect(e.set.mock.calls).toEqual([["new words"]]);
});
it("a value synced in while the cell is open, with nothing typed, is not written back to the old one", () => {
  const e = open(), theirs = structuredClone(page); theirs.properties.Name.rich_text[0]!.plain_text = "theirs";
  e.view.rerender(<Cell schema={{ name: "Name", type: "rich_text" } as never} page={theirs as never} set={e.set} pick={() => undefined} />);
  act(() => void fireEvent.blur(e.box));
  expect(e.set).not.toHaveBeenCalled();
});
it("the app is left while a cell is being typed in: saved at once, as the app may be closed next", () => {
  const e = open();
  act(() => void fireEvent.change(e.box, { target: { value: "new words" } }));
  const seen = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
  act(() => void document.dispatchEvent(new Event("visibilitychange")));
  seen.mockRestore();
  expect(e.set.mock.calls).toEqual([["new words"]]);
});
