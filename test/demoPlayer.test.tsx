// @vitest-environment jsdom
// ADR 0070 (R2) acceptance: a demo plays over the real app, saves nothing, moves a pointer, and with reduced motion shows static captioned steps.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import Ajv2020 from "ajv/dist/2020";
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Replay } from "../src/renderer/Replay";
import { REDUCE_MOTION_KEY } from "../src/renderer/theme";
import { frames, type DemoTrack } from "../src/shell/demoTrack";

afterEach(() => { cleanup(); localStorage.clear(); });
const track: DemoTrack = { version: 1, title: "Tour", steps: [
  { do: "caption", text: "Welcome" }, { do: "highlight", target: { label: "Add" } }, { do: "tap", target: { label: "Add" } }, { do: "wait", ms: 500 }, { do: "set", path: "/n", value: 2 }, { do: "caption", text: "All done" } ] };
const pkg = { name: "T", description: "", utopia: { v: 1, id: "t" }, messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: "https://utopia.dev/catalog/v1", dataModel: { n: 1 }, components: [{ id: "root", component: "Text", text: { "@path": "/n" } }] } }] } as never;

describe("demo player", () => {
  it("the track is valid demo.schema.json", () => {
    const v = new Ajv2020({ strict: false }).compile(JSON.parse(readFileSync("spec/v3/demo.schema.json", "utf8")));
    expect(v(track)).toBe(true);
  });
  it("reduced motion: static frames, no pointer, no timing, wait/highlight dropped", () => {
    const f = frames(track, true);
    expect(f.map((x) => x.step.do)).toEqual(["caption", "tap", "set", "caption"]);
    expect(f.every((x) => !x.point && x.ms === 0)).toBe(true);
  });
  it("normal motion: pointer moves on tap and highlight, each step is timed", () => {
    const f = frames(track, false);
    expect(f.filter((x) => x.point).map((x) => x.step.do)).toEqual(["highlight", "tap"]);
    expect(f.find((x) => x.step.do === "wait")?.ms).toBe(500);
  });
  it("reduced motion player: shows captions, Next steps through, Done ends", async () => {
    localStorage.setItem(REDUCE_MOTION_KEY, "on");
    const onDone = vi.fn();
    render(<Replay pkg={pkg} track={track} onDone={onDone} />);
    expect(screen.getByText("Welcome")).toBeTruthy();
    expect(screen.queryByTestId("demo-pointer")).toBeNull();
    for (let i = 0; i < 3; i++) await act(async () => void fireEvent.click(screen.getByText("Next")));
    expect(screen.getByText("All done")).toBeTruthy();
    await act(async () => void fireEvent.click(screen.getByText("Done")));
    expect(onDone).toHaveBeenCalledTimes(1);
  });
});
