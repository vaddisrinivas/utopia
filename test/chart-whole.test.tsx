// @vitest-environment jsdom
// Habits and Bird Sightings count things: the axis read 1, 0.8, 0.5, 0.3 or 2, 1, 1, 0, 0, and the first name was cut ("ablet stretch").
import { cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
const drawn = vi.hoisted(() => [] as { maxValue: number; stepValue: number; noOfSections: number; initialSpacing: number; barWidth: number }[]);
vi.mock("react-native-gifted-charts", async (o) => ({ ...(await o<object>()), BarChart: (p: (typeof drawn)[number]) => (drawn.push(p), null) }));
import { AppView } from "@utopia/core/AppView";
import { AppRuntime } from "@utopia/runtime/runtime";
import { CATALOG_ID } from "@utopia/runtime/package";
import { parseV1 } from "./support/v1";
import "../src/shell/host";

const show = (components: object[], dataModel: object = {}) => render(<AppView runtime={new AppRuntime(parseV1({ name: "T", description: "t", utopia: { v: 1, id: "t" }, messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: CATALOG_ID, dataModel, components } }] }), undefined, { save: () => undefined, toast: () => undefined })} />);
afterEach(() => { cleanup(); drawn.length = 0; });
const chart = async (more: object, rows: object[]) => { show([{ id: "root", component: "Plot", variant: "bar", data: { "@path": "/rows" }, ...more }], { rows }); await waitFor(() => expect(drawn.length).toBeGreaterThan(0)); return drawn.at(-1)!; };

it("a count of 1 or 2 stands on whole steps, stacked or not", async () => {
  expect(await chart({}, [{ label: "Forest", value: 2 }])).toMatchObject({ maxValue: 2, stepValue: 1, noOfSections: 2 });
  cleanup(); drawn.length = 0;
  expect(await chart({ variant: "stacked", keys: ["a", "b"] }, [{ label: "Forest", a: 1, b: 1 }])).toMatchObject({ maxValue: 2, stepValue: 1, noOfSections: 2 });
});
it("measures keep their fractions", async () => expect(await chart({}, [{ label: "km", value: 0.9 }])).toMatchObject({ maxValue: 1, stepValue: 0.25 }));
it("the first name has room to the left of its bar", async () => {
  const p = await chart({}, [{ label: "Tablet stretch", value: 1 }]);
  expect(p.initialSpacing + p.barWidth / 2).toBeGreaterThanOrEqual(35); // half of "Tablet stretch" as an iPad drew it, 70 points wide
});
