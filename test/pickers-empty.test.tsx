// @vitest-environment jsdom
// An app opens empty (WALK-sample): from its add button a person can save a first entry. Where a picker must be answered and has nothing in it, the same screen adds the missing thing.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { afterEach, expect, it, vi } from "vitest";
vi.mock("@utopia/native/skiaReady", () => ({ skiaReady: async () => undefined }));
import { startData } from "@utopia/runtime/demoData";
import { parsePackage } from "@utopia/runtime/package";
import { AppRuntime } from "@utopia/runtime/runtime";
import { loadTypes } from "@utopia/runtime/typefns";
import { AppView } from "@utopia/core/AppView";

afterEach(() => (cleanup(), localStorage.clear()));
type Data = Record<string, unknown>;
function open(id: string, over: Data = {}) {
  const said: string[] = [];
  const pkg = parsePackage(JSON.parse(readFileSync(`apps/${id}.utopia.json`, "utf8")));
  const rt = new AppRuntime(pkg, { ...startData(pkg), ...over } as never, { native: async () => null, save: () => undefined, toast: (m) => void said.push(String(m)) });
  render(<AppView runtime={rt} />);
  return { rows: (list: string) => (rt.data[list] as unknown[] | undefined)?.length ?? 0, said: () => said.join(" | "), go: (to: string) => act(async () => void rt.run([{ go: to }], {})), type: (path: string, value: unknown) => act(async () => void rt.write(path, value)) };
}
const press = async (name: string | RegExp) => {
  const found = await screen.findAllByRole("button", { name }, { timeout: 30_000 }); // the screen draws after its parts load
  await act(async () => void fireEvent.click(found.at(-1)!));
};
const pick = async (label: string) => {
  const found = await screen.findAllByText(label, {}, { timeout: 30_000 });
  await act(async () => void fireEvent.click(found.at(-1)!));
};

/** app, its add button, what gets typed, its save button, the list that gains the first entry. */
const PLAIN: [string, string, Data, string, string][] = [
  ["car-care", "+ Service", { "/draft/name": "Oil" }, "Save", "services"],
  ["fuel-log", "+ Fill-up", { "/draft/station": "Corner", "/draft/litres": 30, "/draft/odometer": 1000, "/draft/tripKm": 300, "/draft/pricePerL": 1.5 }, "Save entry", "fillups"],
  ["med-daily-doses", "+ Dose", { "/draft/name": "Vitamin D" }, "Save", "doses"],
  ["pill-organizer", "+ Compartment", {}, "Save", "days"],
  ["planner-event-calendar", "+ Event", { "/draft/title": "Dentist" }, "Save", "events"],
  ["money", "Add an expense", { "/draft/amount": 4, "/draft/name": "Coffee" }, "Save", "expenses"],
];
it.each(PLAIN)("%s: the first entry saves from an empty app", async (id, add, fields, save, list) => {
  await loadTypes(parsePackage(JSON.parse(readFileSync(`apps/${id}.utopia.json`, "utf8")))); // the shell does this when an app opens
  const app = open(id);
  await press(add);
  for (const [path, value] of Object.entries(fields)) await app.type(path, value);
  if (id === "money") await pick("Food");
  await press(save);
  expect(app.rows(list), app.said()).toBe(1);
});

it("story-branching: the first scene and a choice are made on the one author screen", async () => {
  const app = open("story-branching", { scenes: [], choices: [] }); // it comes with a story; here it is empty
  await press(/Start|Write|Edit/);
  await app.type("/draft/sc/title", "The door");
  await press("Save scene");
  expect(app.rows("scenes"), app.said()).toBe(1);
});

it("group-expenses: with nobody in the group, the expense screen adds people and saves", async () => {
  const app = open("group-expenses");
  await press("+ Expense");
  await app.type("/draft/what", "Dinner");
  await app.type("/draft/amount", 20);
  for (const name of ["Asha", "Ben"]) {
    await app.type("/ui/newMember", name);
    await press("Add person");
  }
  await pick("Asha");
  if (app.rows("members") === 2) await act(async () => void screen.getAllByText("Ben").forEach((el) => fireEvent.click(el)));
  await press("Save");
  expect(app.rows("expenses"), app.said()).toBe(1);
});

it("envelope-budget: with no envelope, the spending screen adds one and saves", async () => {
  const app = open("envelope-budget");
  await press("+ Spend");
  await app.type("/tx/amount", 12);
  await app.type("/ui/newEnv", "Food");
  await press("Add envelope");
  await press("Save");
  expect(app.rows("transactions"), app.said()).toBe(1);
});

it.each(["bills", "rules"])("envelope-budget %s: the envelope can be added there too", async (to) => {
  const app = open("envelope-budget");
  await app.go(to);
  if (to === "bills") await press("+ Bill");
  await app.type("/ui/newEnv", "Home");
  await press("Add envelope");
  expect(app.rows("envelopes"), app.said()).toBe(1);
});

it("studio-os: billing with no client offers one", async () => {
  const app = open("studio-os");
  await app.go("billing");
  await press("New client");
  await app.type("/draft/client/name", "Acme");
  await press("Save");
  expect(app.rows("clients"), app.said()).toBe(1);
});
