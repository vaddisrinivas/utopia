// @vitest-environment jsdom
// Quiz Streak: the line on top counts questions from one and says what each number is.
import { act, fireEvent, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
vi.mock("expo", async () => ({ ...(await import("expo-modules-core")), requireOptionalNativeModule: () => null, reloadAppAsync: async () => undefined, isRunningInExpoGo: () => false, requireNativeView: () => () => null }));
const { AppView } = await import("@utopia/core/AppView"), { AppRuntime } = await import("@utopia/runtime/runtime"), { parsePackage } = await import("@utopia/runtime/package");

it("the first question is number one, also once it is answered; right answers and the run are named", async () => {
  const rt = new AppRuntime(parsePackage(JSON.parse(readFileSync("apps/quiz-streak.utopia.json", "utf8"))), undefined, { native: async () => undefined });
  const right = () => (rt.data as unknown as { view: { q: { ans: string } } }).view.q.ans;
  await rt.run([{ op: "add", path: "/ui", value: { qi: 0, picked: "", score: 0, asked: 0, streak: 0 } }] as never, {});
  render(<AppView runtime={rt} />);
  expect(screen.getByText("Question 1 of 10 · 0 right · 0 in a row")).toBeTruthy();
  await act(async () => void fireEvent.click(screen.getByText(right())));
  expect(await screen.findByText("Question 1 of 10 · 1 right · 1 in a row")).toBeTruthy();
  await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Next question" })));
  expect(await screen.findByText("Question 2 of 10 · 1 right · 1 in a row")).toBeTruthy();
  expect(screen.getByText(/^Best \d+ in a row$/)).toBeTruthy();
});
