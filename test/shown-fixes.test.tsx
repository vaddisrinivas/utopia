// @vitest-environment jsdom
// Small faults a person saw on screen, each mounted as an app mounts it: a database's calendar and timeline, a note's page, a list's arrow keys, the number stepper, cardboard VR and a paused game.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MessageProcessor } from "@utopia/a2ui";
import { NOTION_CATALOG_ID, NOTION_COMPONENT_TYPES } from "@utopia/blocks/notionCatalog";
import "./stubs/layout";

const env = vi.hoisted(() => ({ locale: "en-US", marked: undefined as undefined | Record<string, unknown>, stopped: 0, sensor: undefined as undefined | ((stop: () => void) => void) }));
vi.mock("@utopia/core/host", async (o) => ({ ...(await o<object>()), locale: () => env.locale }));
vi.mock("react-native-calendars", async (stub) => ({ ...(await stub<object>()), Calendar: (p: { markedDates?: Record<string, unknown>; onDayPress?: (d: { dateString: string }) => void }) => { env.marked = p.markedDates; return <button onClick={() => p.onDayPress?.({ dateString: "2026-12-08" })}>the 8th</button>; } }));
vi.mock("@utopia/native/headLook", () => ({ startHeadLook: () => new Promise((ok) => { env.sensor = ok as never; }) }));
vi.mock("@utopia/native/Scene3D", () => ({ default: () => null }));
vi.mock("@shopify/react-native-skia", () => ({ Canvas: () => null, Fill: () => null, Group: () => null, ImageSVG: () => null, Skia: {} }));
vi.mock("@utopia/native/SkiaDraw", () => ({ Scene: () => null, useSizes: () => null }));

beforeEach(() => Object.assign(env, { locale: "en-US", marked: undefined, stopped: 0, sensor: undefined }));
afterEach(cleanup);
const wait = (ms = 80) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
const mount = async (components: unknown[], dataModel: object) => {
  const { A2uiSurface } = await import("@utopia/core/Surface"), { utopiaRendererCatalog } = await import("@utopia/kit/catalog/utopiaCatalog"), { utopiaCatalogSpec } = await import("@utopia/runtime/package");
  const p = new MessageProcessor({ catalogs: [{ ...utopiaCatalogSpec, id: NOTION_CATALOG_ID, components: new Set([...utopiaCatalogSpec.components, ...NOTION_COMPONENT_TYPES]) }] });
  expect(p.process([{ version: "1.0", createSurface: { surfaceId: "s", catalogId: NOTION_CATALOG_ID, components, dataModel } }] as never) ?? []).toEqual([]);
  render(<A2uiSurface processor={p} surfaceId="s" catalogs={[{ ...utopiaRendererCatalog, id: NOTION_CATALOG_ID }]} />); await wait(200);
  return { data: () => p.getSurface("s")!.data as Record<string, any>, set: (path: string, value: unknown) => act(async () => void p.process([{ version: "1.0", updateDataModel: { surfaceId: "s", path, value } }] as never)) };
};
const db = (days: string[]) => ({ schema: { object: "database", id: "d", title: [], properties: { Name: { id: "title", name: "Name", type: "title", title: {} }, Due: { id: "due", name: "Due", type: "date", date: {} } } }, rows: days.map((d) => ({ object: "page", id: d, properties: { Name: { id: "title", type: "title", title: [{ type: "text", text: { content: `on ${d}` }, plain_text: `on ${d}` }] }, Due: { id: "due", type: "date", date: { start: d } } } })) });
const view = (component: string) => [{ id: "root", component, database: { path: "/db" }, dateProperty: "Due" }];
const day = (n: number) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);

it("the day tapped in a database's calendar is the marked one", async () => {
  await mount(view("CalendarView"), { db: db(["2026-12-07", "2026-12-08"]) });
  fireEvent.click(screen.getByText("the 8th")); await wait();
  expect(env.marked?.["2026-12-08"]).toMatchObject({ selected: true });
});
it("a timeline longer than its grid starts today and turns a month at a time", async () => {
  await mount(view("TimelineView"), { db: db([day(-400), day(2), day(100)]) });
  expect(screen.queryByText(`on ${day(2)}`)).not.toBeNull();
  expect(screen.queryByText(`on ${day(-400)}`)).toBeNull();
  for (let i = 0; i < 2; i++) { fireEvent.click(screen.getByRole("button", { name: "Next month" })); await wait(); }
  expect(screen.queryByText(`on ${day(100)}`)).not.toBeNull();
});
it("another note opens clean: nothing half typed for the last one", async () => {
  const note = (id: string) => ({ id, title: id, children: [], tags: [], parent: "" });
  const m = await mount([{ id: "root", component: "DocPage", list: "/pages", note: { "@path": "/open" } }], { pages: [note("a"), note("b")], open: "a", checks: [] });
  fireEvent.click(screen.getByRole("button", { name: "Add a property" })); await wait();
  fireEvent.change(screen.getByLabelText("Property name"), { target: { value: "for a" } });
  await m.set("/open", "b"); await wait();
  expect(screen.queryByLabelText("Property name")).toBeNull();
});
it("the arrow keys go through a list of `item` rows that asks for keys", async () => {
  await mount([{ id: "root", component: "List", children: { path: "/rows", componentId: "r" }, keys: true, item: { title: { "@path": "title" }, action: { event: { name: "open" } } } }, { id: "r", component: "Text", text: { "@path": "title" } }], { rows: [{ id: "1", title: "One" }, { id: "2", title: "Two" }] });
  const rows = screen.getAllByRole("button");
  act(() => rows[0]!.focus()); fireEvent.keyDown(rows[0]!, { key: "ArrowDown" });
  expect(document.activeElement).toBe(rows[1]);
});
it("the stepper writes the decimal mark the field reads", async () => {
  env.locale = "de-DE";
  const m = await mount([{ id: "root", component: "TextField", variant: "number", label: "Weight", value: { "@path": "/n" } }], { n: "1,125" });
  fireEvent.click(screen.getByRole("button", { name: "Increase Weight" }));
  fireEvent.click(screen.getByRole("button", { name: "Increase Weight" }));
  expect(m.data().n).toBe("3,125");
});
it("cardboard left before the sensor answered: the sensor is stopped when it does", async () => {
  const { Scene3DBar } = await import("@utopia/kit/components/scene3dBar"), { parseScene } = await import("@utopia/blocks/scene3d");
  render(<Scene3DBar scene={parseScene({ vr: true, nodes: [{ id: "a", kind: "box", size: 1 }] }, { accent: "#3d6fff", bg: "#101010", danger: "#ff0000" })} still hosts={[]} engine={{ current: null }} onProblem={() => undefined} />);
  fireEvent.click(screen.getByRole("button", { name: "Cardboard" }));
  fireEvent.click(screen.getByRole("button", { name: "Leave cardboard VR" }));
  await act(async () => env.sensor!(() => void env.stopped++));
  expect(env.stopped).toBe(1);
});
it("a key held as the game pauses is let go", async () => {
  const { default: GameView } = await import("@utopia/kit/capabilities/game/GameView"), { Game } = await import("@utopia/blocks/game"), fed = vi.spyOn(Game.prototype, "feed"), no = () => undefined;
  render(<GameView game={{ world: { w: 100, h: 100 }, entities: [], input: [{ from: "key:ArrowLeft", to: "left" }] } as never} w={320} label="Game" still={false} hosts={[]} level={0} autoplay ok={() => false} onScore={no} onLevel={no} onEnd={no} />);
  await wait(); fireEvent.keyDown(window, { key: "ArrowLeft" });
  expect(fed.mock.calls.at(-1)).toEqual(["key:ArrowLeft", 1]);
  cleanup();
  expect(fed.mock.calls.at(-1)).toEqual(["key:ArrowLeft", 0]);
  fed.mockRestore();
});
