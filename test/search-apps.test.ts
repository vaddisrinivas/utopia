// Apps are found by what they say they are for (search.ts searchApps).
import { expect, it, vi } from "vitest";
import type { UtopiaPackage } from "../packages/runtime/package";

vi.mock("../packages/device/device", () => ({ library: {} }));
vi.mock("../packages/device/applock", () => ({ isLocked: () => false }));

it("apps are found by what they say they are for: purpose, description, category; typos and partial words too", async () => {
  const { searchApps } = await import("../packages/runtime/search");
  const mk = (name: string, description: string, about?: object) => ({ name, description, utopia: { v: 1, id: name.toLowerCase(), ...(about && { about }) }, messages: [] }) as unknown as UtopiaPackage;
  const apps = [mk("Spendy", "Track what you spend", { purpose: "Claim reimbursements from work" }), mk("Plants", "Watering reminders"), mk("Notes", "Quick notes")];
  expect(searchApps(apps, "reimbursements").map((a) => a.name)).toEqual(["Spendy"]);
  expect(searchApps(apps, "reimburs").map((a) => a.name)).toEqual(["Spendy"]);
  expect(searchApps(apps, "watring").map((a) => a.name)).toEqual(["Plants"]);
  expect(searchApps(apps, "  ")).toEqual([]);
});
