// @vitest-environment jsdom
// Meal Planner: Plan on a recipe, pressed on the screen, with more than one recipe in the box.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { afterEach, expect, it, vi } from "vitest";
vi.mock("expo", async () => ({ ...(await import("expo-modules-core")), requireOptionalNativeModule: () => null, reloadAppAsync: async () => undefined, isRunningInExpoGo: () => false, requireNativeView: () => () => null }));
const { AppView } = await import("@utopia/core/AppView"), { AppRuntime } = await import("@utopia/runtime/runtime"), { parsePackage } = await import("@utopia/runtime/package");
afterEach(cleanup);

it("Plan buys what that recipe needs and nothing of the others, and the meal knows its recipe", async () => {
  const recipe = (id: string, name: string) => ({ id, name, slot: "Breakfast", prep: 5, kcal: 340, protein: 14, carbs: 52, fat: 9 });
  const recipes = [recipe("o", "Oats"), recipe("s", "Soup")], ingredients = [{ id: "1", recipe: "Oats", recipeId: "o", item: "Rolled oats", qty: "50 g" }, { id: "2", recipe: "Soup", recipeId: "s", item: "Leeks", qty: "2" }];
  const rt = new AppRuntime(parsePackage(JSON.parse(readFileSync("apps/nutri-meal-plan-week.utopia.json", "utf8"))), { recipes, ingredients, meals: [], shop: [] } as never, { native: async () => undefined });
  const now = () => rt.data as unknown as { shop: { item: string }[]; meals: { name: string; recipeId?: string }[] };
  render(<AppView runtime={rt} />);
  await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Recipes" })));
  await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Plan Oats" })));
  await vi.waitFor(() => expect(now().meals).toHaveLength(1));
  await vi.waitFor(() => expect(now().shop.map((s) => s.item)).toEqual(["Rolled oats"]));
  expect(now().meals[0]).toMatchObject({ name: "Oats", recipeId: "o" });
});
