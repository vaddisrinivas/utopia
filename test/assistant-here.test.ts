// What the assistant is told about where you are, how a risky step is described, and the month's cost.
import { beforeEach, expect, it, vi } from "vitest";
import { hereText } from "@utopia/ai/here";
import { addSpend, spendOf, spendText } from "@utopia/runtime/spend";

vi.mock("@utopia/device/device", () => ({ library: { aiUrl: () => "", key: () => "", data: () => undefined, get: (id: string) => (id === "budget" ? { name: "Budget" } : null) } }));
beforeEach(() => {
  const m = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) });
});

it("says nothing on Home or in the chat; names the app and a started form elsewhere, and says to finish it", () => {
  expect(hereText({ path: "/" })).toBe("");
  expect(hereText({ path: "/chat" })).toBe("");
  expect(hereText({ path: "/app/budget", app: "budget" })).toContain("the Budget app (budget)");
  const t = hereText({ path: "/app/budget", app: "budget", draft: { title: "Rent", amount: "", tags: [], note: "x".repeat(300) } });
  expect(t).toContain('title: "Rent"');
  expect(t).not.toContain("amount:"); // empty fields are not a form started
  expect(t).toContain("Help them finish it");
  expect(t.length).toBeLessThan(500); // long values are cut
});

it("adds up the month: requests, tokens, and the cost of the priced ones", () => {
  const jan = new Date("2027-01-15T10:00:00Z").getTime();
  addSpend({ input: 1000, output: 200, cost: 0.01 }, jan);
  addSpend({ input: 500, output: 100 }, jan + 1); // a model with no known price
  expect(spendOf(jan)).toMatchObject({ requests: 2, input: 1500, output: 300, cost: 0.01, priced: 1 });
  expect(spendText(spendOf(jan))).toBe("2 · $0.01 (1 priced)");
  expect(spendOf(new Date("2027-02-01T00:00:00Z").getTime()).requests).toBe(0);
  expect(spendText({ requests: 3, input: 3000, output: 1000, cost: 0, priced: 0 })).toBe("3 · 4k tokens");
});
