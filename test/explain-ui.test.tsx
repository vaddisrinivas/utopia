// @vitest-environment jsdom
// The screen side of explaining: a streak marked `score` is hidden by "Hide scores and streaks", and a tapped total opens how it was worked out.
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { AppView } from "../src/renderer/AppView";
import type { UtopiaPackage } from "../packages/runtime/package";
import { AppRuntime } from "../packages/runtime/runtime";

afterEach(() => (cleanup(), localStorage.clear()));
const pkg = {
  name: "Budget", description: "",
  utopia: { v: 1, id: "budget", lists: { items: { title: "text", amount: "number" } },
    computed: { "/total": { "@call": "sum", args: { list: { "@path": "/items" }, field: "amount" } } } },
  messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: "https://utopia.dev/catalog/v1", dataModel: { items: [{ id: "a", title: "Rent", amount: 900 }, { id: "b", title: "Gym", amount: "" }] }, components: [
    { id: "root", component: "Column", children: ["total", "streak"] },
    { id: "total", component: "Stat", label: "Spent", value: { "@path": "/total" } },
    { id: "streak", component: "Stat", score: true, label: "Streak", value: "12" },
  ] } }],
} as unknown as UtopiaPackage;

it("shows a streak by default, hides it with Hide scores and streaks", () => {
  const rt = () => new AppRuntime(pkg, undefined, { save: () => undefined });
  render(<AppView runtime={rt()} />);
  expect(screen.queryByText("Streak")).not.toBeNull();
  cleanup();
  localStorage.setItem("utopia:calm", "1");
  render(<AppView runtime={rt()} />);
  expect(screen.queryByText("Streak")).toBeNull();
  expect(screen.queryByText("Spent")).not.toBeNull(); // everything else stays
});

it("a total is tappable: it opens the rows counted, and what was missing", () => {
  render(<AppView runtime={new AppRuntime(pkg, undefined, { save: () => undefined })} />);
  fireEvent.click(screen.getByText("Spent"));
  expect(screen.getByText("How this was worked out")).toBeTruthy();
  expect(screen.getByText("Rent · 900")).toBeTruthy();
  expect(screen.getByText("Missing, so skipped")).toBeTruthy();
  expect(screen.getAllByText(/^Gym/).length).toBeGreaterThan(0);
});
