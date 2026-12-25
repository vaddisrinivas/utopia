// @vitest-environment jsdom
// Kit findings of the 2.8.8 analysis round (KIT-*): each case is what a person saw.
import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Platform } from "react-native";
import { AppView } from "@utopia/core/AppView";
import { CATALOG_ID } from "@utopia/runtime/package";
import { hook } from "@utopia/util/say";
import { checkV1 as check, parseV1 as parsePackage } from "./support/v1";
import { AppRuntime } from "@utopia/runtime/runtime";
import { elsewhere } from "@utopia/util/elsewhere";
import { arProblems } from "@utopia/blocks/scene3d";

// The chart library draws SVG jsdom can't measure: show which chart is drawn and with what. (All drawing libraries share one stub file in tests, so keep its other names.)
vi.mock("react-native-gifted-charts", async (real) => ({ ...(await real<object>()), Image: (p: { source: { uri: string }; onError: () => void }) => <button data-testid="img" onClick={p.onError}>{p.source.uri}</button>, ...Object.fromEntries(["LineChart", "BarChart", "PieChart", "RadarChart", "PopulationPyramid"].map((n) => [n, (p: { data?: unknown; isAnimated?: boolean }) => <span data-testid={n} data-rows={JSON.stringify(p.data)} data-moves={String(p.isAnimated)} />])) }));

const show = (components: Record<string, unknown>[], data: Record<string, unknown> = {}, hosts: string[] = [], actions: Record<string, unknown> = {}) => {
  const pkg = parsePackage({
    name: "T", description: "t", utopia: { v: 1, id: "t", actions, ...(hosts.length ? { permissions: ["web"], hosts } : {}) },
    messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: CATALOG_ID, dataModel: { ui: {}, ...data }, components: [{ id: "root", component: "Column", children: components.map((c) => String(c.id)) }, ...components] } }],
  });
  expect(check(pkg)).toEqual([]);
  const rt = new AppRuntime(pkg, undefined, { save: () => undefined, native: async () => undefined });
  render(<AppView runtime={rt} />);
  return rt;
};
const P = (path: string) => ({ "@path": path });
const plot = (variant: string, rows: unknown[], more: object = {}) => show([{ id: "p", component: "Plot", variant, data: P("/rows"), ...more }], { rows });
const drawn = async (kind: string) => JSON.parse((await screen.findByTestId(kind)).getAttribute("data-rows")!) as { value: number; text: string }[];
const days = (n: number) => Array.from({ length: n }, (_, i) => ({ label: `d${i}`, value: i + 1 }));

describe("Media", () => {
  it("an entry that kept only the word of an unfinished recording offers nothing to play or open", () => {
    show([{ id: "a", component: "AudioPlayer", url: P("/audio") }], { audio: "recording" });
    expect(screen.getByText("Recording not finished")).toBeTruthy();
    expect(screen.queryByText("Open link")).toBeNull();
  });
});

describe("Plot", () => {
  it("variant columns draws bars, not a line", async () => {
    plot("columns", days(3));
    expect(await drawn("BarChart")).toHaveLength(3);
    expect(screen.queryByTestId("LineChart")).toBeNull();
  });
  it("KIT-5: a long line keeps its newest row", async () => {
    plot("line", days(200));
    const d = await drawn("LineChart");
    expect([d.length, d[0].text, d[59].text]).toEqual([60, "d0", "d199"]);
  });
  it("KIT-5: bars that leave rows out say so", () => {
    plot("bar", days(61));
    expect(screen.getByText("Showing the first 60 of 61 points")).toBeTruthy();
  });
  it("KIT-6: a number typed with a comma is charted", async () => {
    const was = hook.locale;
    hook.locale = () => "de";
    try {
      plot("bar", [{ label: "a", value: "72,5" }, { label: "b", value: 1.234 }]);
      expect((await drawn("BarChart")).map((d) => d.value)).toEqual([72.5, 1.234]);
    } finally { hook.locale = was; }
  });
  it("KIT-7: a pyramid with left and right values is drawn", async () => {
    plot("pyramid", [{ label: "0-9", left: 5, right: 4 }]);
    expect(await screen.findByTestId("PopulationPyramid")).toBeTruthy();
  });
});

describe("KIT-4: a half-written address", () => {
  it.each(["https://", "http://"])("Media %s shows a link card", (url) => {
    show([{ id: "m", component: "Media", url }]);
    expect(screen.getByText("Open link")).toBeTruthy();
  });
  it("Lottie says it is blocked", () => {
    show([{ id: "l", component: "Lottie", url: "https://" }]);
    expect(screen.getByText(/Animation blocked/)).toBeTruthy();
  });
  it("a scene's or drawing's blocked note names it instead of throwing", () => {
    expect(arProblems({ id: "a", nodes: [{ id: "n", kind: "model", src: "http://" }] }, { permissions: ["ar"] }).join()).toContain("http://");
  });
});

/** A moment in a time zone: India, just after its midnight. */
const at = (tz: string, now: string, run: () => void) => {
  const was = process.env.TZ;
  process.env.TZ = tz;
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(now) });
  try { run(); } finally { vi.useRealTimers(); process.env.TZ = was; }
};

describe("dates are the person's own day", () => {
  const NIGHT = "2026-12-22T20:30:00.000Z"; // 02:00 on the 23rd in India
  it("KIT-8: the timeline starts today", () => at("Asia/Kolkata", NIGHT, () => {
    show([{ id: "t", component: "TimeGrid", layout: "timeline", days: 3, data: P("/rows") }], { rows: [] });
    expect(screen.getByLabelText(/December 23/)).toBeTruthy();
    expect(screen.queryByLabelText(/December 22/)).toBeNull();
  }));
  it("KIT-9: a countdown to a date ends at this place's midnight", () => at("America/New_York", "2026-12-24T12:00:00-05:00", () => {
    show([{ id: "c", component: "Countdown", to: "2026-12-25" }]);
    expect(screen.getByText("12")).toBeTruthy(); // hours left, not 7
  }));
  it("KIT-10: a note edited after midnight counts on that day", () => at("Asia/Kolkata", NIGHT, () => {
    show([{ id: "h", component: "Heatmap", data: P("/rows"), dateKey: "updated" }], { rows: [{ updated: NIGHT }] });
    expect(screen.getByRole("img").getAttribute("aria-label")).toContain("most on 2026-12-23");
  }));
});

describe("KIT-12: a column that only looks empty", () => {
  it("offers no remove button while hidden cards are in it", () => {
    show([{ id: "b", component: "Board", data: P("/cards"), columns: P("/cols"), field: "status", editColumns: true, where: P("/ui/where") }],
      { cards: [{ id: "1", title: "Theirs", status: "Doing", who: "bo" }], cols: [{ name: "To do" }, { name: "Doing" }], ui: { where: { who: "ann" } } });
    fireEvent.click(screen.getByRole("button", { name: "Edit column Doing" }));
    expect(screen.queryByRole("button", { name: "Remove empty column" })).toBeNull();
    expect(screen.getByLabelText("Column name")).toBeTruthy();
  });
});

describe("KIT-13: a picture that failed", () => {
  it("is tried again when its address changes, and on a tap", () => {
    const rt = show([{ id: "i", component: "Image", url: P("/ui/url") }, { id: "n", component: "Button", child: "l", action: { event: { name: "next" } } }, { id: "l", component: "Text", text: "Next" }],
      { ui: { url: "https://a.test/1.png" } }, ["a.test"], { next: [{ set: "/ui/url", to: "https://a.test/2.png" }] });
    fireEvent.click(screen.getByTestId("img"));
    expect(screen.queryByTestId("img")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Couldn't load/ }));
    fireEvent.click(screen.getByTestId("img"));
    act(() => void fireEvent.click(screen.getByRole("button", { name: "Next" })));
    expect(rt.read("/ui/url")).toBe("https://a.test/2.png");
    expect(screen.getByTestId("img").textContent).toBe("https://a.test/2.png");
  });
});

describe("PHONES-iosAxis: names under a chart on iPhone", () => {
  it.each([["ios", "bar", "BarChart", "false"], ["ios", "line", "LineChart", "false"], ["web", "bar", "BarChart", "true"]])("%s %s chart: fading in %s", async (os, variant, kind, moves) => {
    const was = Platform.OS;
    Platform.OS = os as typeof was;
    try {
      plot(variant, days(3));
      expect((await screen.findByTestId(kind)).getAttribute("data-moves")).toBe(moves);
    } finally { Platform.OS = was; }
  });
});

describe("a file that stayed with somebody else in a shared app", () => {
  const STAYS = "This file is only with the person who added it: photos, recordings and files don't reach others in a shared app. If you added it, sync your devices.";
  it.each(["Image", "AudioPlayer", "Media"])("%s: one sentence in its place; a file that is here shows as ever", async (component) => {
    elsewhere.note = (uri) => (uri.includes("hers") ? Promise.resolve(STAYS) : uri.includes("mine") ? Promise.resolve("") : undefined);
    try {
      const rt = show([{ id: "a", component, url: P("/url"), description: "Photo" }], { url: "media:hers.jpg" });
      expect(await screen.findByText(STAYS)).toBeTruthy();
      await act(async () => rt.write("/url", "media:mine.jpg"));
      expect(screen.queryByText(STAYS)).toBeNull();
    } finally { elsewhere.note = () => undefined; }
  });
});
