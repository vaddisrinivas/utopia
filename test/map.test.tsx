// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { describe, expect, it, vi } from "vitest";
import { AppView } from "@utopia/core/AppView";
import { fitView, mapPins } from "@utopia/kit/components/standard";
import { CATALOG_ID } from "@utopia/runtime/package";
import { checkV1 as check, parseV1 as parsePackage } from "./support/v1";
import { AppRuntime } from "@utopia/runtime/runtime";

vi.mock("expo-image", async (orig) => ({ ...(await orig<object>()), Image: (p: { source: { uri: string } }) => createElement("img", { src: p.source.uri }) }));

const place = (name: string, lat: unknown, lng: unknown) => ({ id: name, name, lat, lng });
const PLACES = [place("Paris", 48.85, 2.35), place("Berlin", 52.52, 13.4), place("Broken", "x", 1), place("Null", null, null), place("Far", 91, 0), place("Rome", "41.9", "12.5")];

describe("Map pins", () => {
  it("skips items with a missing or invalid lat or lng", () => {
    expect(mapPins(PLACES, "lat", "lng").map((p) => p.i)).toEqual([0, 1, 5]);
    expect(mapPins([{ la: 1, ln: 2 }], "la", "ln")).toEqual([{ i: 0, lat: 1, lng: 2 }]);
  });
  it("one pin keeps the zoom, many fit with padding", () => {
    expect(fitView([{ lat: 10, lng: 10 }], 360, 260).z).toBe(14);
    expect(fitView([{ lat: 10, lng: 10 }], 360, 260, 9).z).toBe(9);
    expect(fitView([{ lat: 10, lng: 10 }, { lat: 10, lng: 10 }], 360, 260).z).toBe(14);
    const pins = [{ lat: 48.85, lng: 2.35 }, { lat: 52.52, lng: 13.4 }], v = fitView(pins, 360, 260);
    expect(v.z).toBeGreaterThan(3);
    expect(v.z).toBeLessThan(8);
    const xs = pins.map((p) => ((p.lng + 180) / 360) * 2 ** v.z * 256 - v.x * 2 ** v.z * 256 + 180);
    expect(Math.min(...xs)).toBeGreaterThanOrEqual(36); // padding kept on both sides
    expect(Math.max(...xs)).toBeLessThanOrEqual(324);
    expect(fitView(pins, 1200, 260).z).toBeGreaterThanOrEqual(v.z); // wider view, same or closer
  });
});

describe("Map component", () => {
  const show = (map: object, rows: unknown[] = PLACES, hosts = ["openstreetmap.org"], native: (kind: string) => unknown = () => undefined) => {
    const pkg = parsePackage({
      name: "T", description: "t", utopia: { v: 1, id: "t", permissions: ["web"], hosts, actions: { pick: [] } },
      messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: CATALOG_ID, dataModel: { places: rows }, components: [{ id: "root", component: "Column", children: ["m"] }, { id: "m", component: "Map", ...map }] } }],
    });
    expect(check(pkg)).toEqual([]);
    const onAction = vi.fn(), rt = new AppRuntime(pkg, undefined, { save: () => undefined, native: async (k: string) => native(k) });
    rt.onAction = onAction;
    render(<AppView runtime={rt} />);
    return onAction;
  };
  const many = { data: { "@path": "/places" }, latKey: "lat", lngKey: "lng", titleKey: "name", action: { event: { name: "pick", context: { name: { "@path": "name" }, lat: { "@path": "lat" } } } } };

  it("single pin form is unchanged: 9 tiles", () => {
    show({ lat: 1, lng: 1 });
    expect(document.querySelectorAll("img").length).toBe(9);
    expect(screen.getByLabelText("Map at 1, 1")).toBeTruthy();
  });
  it("a map whose tiles are not allowed says so in plain words, not in developer terms", () => {
    show({ lat: 1, lng: 1 }, PLACES, []);
    expect(screen.getByText("Map unavailable")).toBeTruthy();
    expect(screen.queryByText(/hosts/)).toBeNull();
  });
  it("a pin per valid item, tiles from OpenStreetMap, attribution kept", () => {
    show(many);
    expect(screen.getByLabelText("Map with 3 pins")).toBeTruthy();
    for (const n of ["Paris", "Berlin", "Rome"]) expect(screen.getByLabelText(n)).toBeTruthy();
    expect(screen.queryByLabelText("Broken")).toBeNull();
    expect([...document.querySelectorAll("img")].every((i) => i.getAttribute("src")!.startsWith("https://tile.openstreetmap.org/"))).toBe(true);
    expect(screen.getByText("© OpenStreetMap")).toBeTruthy();
  });
  it("a saved part is drawn from this device at a zoom it has, with its own maker's name, and asks the network for nothing", async () => {
    vi.stubGlobal("caches", { open: async () => ({ match: async (k: string) => (k.includes("/__maps/trip-1/12/") ? new Response("png") : undefined) }) });
    vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:tile");
    vi.spyOn(URL, "revokeObjectURL").mockReturnValue(undefined);
    show({ lat: 48.85, lng: 2.35, zoom: 16, region: "Paris" }, PLACES, ["openstreetmap.org"], (k) => (k === "mapRegions" ? [{ name: "Paris", minZoom: 10, maxZoom: 12, attribution: "© Example", dir: "trip-1" }] : undefined));
    expect(await screen.findByText("© Example")).toBeTruthy();
    await vi.waitFor(() => expect([...document.querySelectorAll("img")].map((i) => i.getAttribute("src"))).toEqual(Array(9).fill("blob:tile")));
    vi.unstubAllGlobals();
  });
  it("tapping a pin sends the action with that item as context", () => {
    const onAction = show(many);
    fireEvent.click(screen.getByLabelText("Berlin"));
    expect(onAction).toHaveBeenCalledTimes(1);
    expect(onAction.mock.calls[0][0].action).toMatchObject({ name: "pick", context: { name: "Berlin", lat: 52.52 } });
  });
});
