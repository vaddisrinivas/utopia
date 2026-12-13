// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { Sheet } from "../src/renderer/ui";

afterEach(cleanup);

const App = ({ open }: { open: boolean }) => (
  <div>
    <input aria-label="Relay URL" />
    <Sheet open={open} onClose={() => undefined} panel><button>In sheet</button></Sheet>
  </div>
);

it("closing a sheet releases it at once: nothing of it stays mounted to trap focus or take it back", async () => {
  const { rerender } = render(<App open />);
  expect(screen.queryByText("In sheet")).not.toBeNull();
  await act(async () => rerender(<App open={false} />));
  expect(screen.queryByText("In sheet")).toBeNull();
  const input = screen.getByLabelText("Relay URL") as HTMLInputElement;
  input.focus();
  await new Promise((r) => setTimeout(r, 400)); // past the old fade-out
  expect(document.activeElement).toBe(input);
});
