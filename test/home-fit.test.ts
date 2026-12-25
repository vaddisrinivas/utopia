// Home's first-action cards: the label reads beside the app's name, the accessible name keeps the screen's order, and a card fills its grid cell.
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { parsePackage } from "@utopia/runtime/package";

vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), Platform: { OS: "web" }, Alert: {}, AppState: {}, Linking: {}, Share: {} }));
for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-picker", "expo-location", "expo-notifications", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));
vi.mock("expo-router", () => ({ router: {} }));
const { firstAction } = await import("../src/shell/sys/page");

const json = (p: string) => JSON.parse(readFileSync(p, "utf8"));
const parts = (app: string) => (json(`apps/${app}.utopia.json`).messages as { createSurface?: { components?: Record<string, unknown>[] } }[]).flatMap((m) => m.createSurface?.components ?? []);
const home = Object.fromEntries(parts("system/start").map((c) => [c.id as string, c]));

describe("a first-action card", () => {
  it("names a thing to add, not a bare verb or a page's own tool", () => {
    expect(["my-day", "business-card"].map((id) => firstAction(parsePackage(json(`apps/${id}.utopia.json`))))).toEqual(["+ Task", "+ Add card"]);
  });
  it("is named by what it shows (the app, then the action), with no second label to drift from it", () => {
    expect([home.pgFirstB["@accessibility"], home.pgFirstC.children, home.pgFirstAv["@accessibility"]]).toEqual([undefined, ["pgFirstH", "pgFirstT"], { hidden: true }]);
  });
  it("leaves the folders and Games under the two columns, so they start at the left when one column is empty", () => {
    expect(home.colB.children).toEqual(["cardsL", "indexAll"]);
  });
  it("fills its grid cell, so cards in a row are even", () => {
    expect([home.pgItem.fill, home.pgFirst.weight, home.pgFirstB.weight]).toEqual([true, 1, 1]);
  });
});
