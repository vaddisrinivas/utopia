// @vitest-environment jsdom
// L37 (ADR 0077 §5): every family app has a demo track; each plays to its end without errors over the real app, closes by asking keep or start fresh.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import Ajv2020 from "ajv/dist/2020";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
// jsdom has no WebGPU/WebGL2/Skia: the game canvas and the 3D scene render nothing here (the game and scene tests cover them)
vi.mock("@utopia/kit/capabilities/game/GameView", () => ({ default: () => null }));
vi.mock("@utopia/native/skiaReady", () => ({ skiaReady: async () => undefined }));
vi.mock("@utopia/kit/components/draw", async (orig) => { const m = await orig<typeof import("@utopia/kit/components/draw")>(); return { ...m, DRAW: { ...m.DRAW, Scene3D: () => null } }; });
vi.mock("@utopia/kit/components/scene3dBar", async (orig) => ({ ...(await orig<typeof import("@utopia/kit/components/scene3dBar")>()), DrawScene: () => null }));
import { Replay } from "../src/shellui/Replay";
import { REDUCE_MOTION_KEY } from "@utopia/theme/theme";
import { demoState, endDemo, startDemo } from "../src/shell/demo";
import type { DemoTrack } from "../src/shell/demoTrack";
import { catalogApps } from "../scripts/lib/catalog";


afterEach(() => { cleanup(); localStorage.clear(); });
const apps = new Map(catalogApps(["apps"]).map((p) => [p.utopia.id, p]));
const ids = readdirSync("catalog/variants").flatMap((d) => readdirSync(`catalog/variants/${d}`).map((f) => f.replace(/\.json$/, ""))).filter((id) => apps.has(id));
const track = (id: string) => JSON.parse(readFileSync(`apps/demos/${id}.demo.json`, "utf8")) as DemoTrack;
const valid = new Ajv2020({ strict: false }).compile(JSON.parse(readFileSync("spec/v3/demo.schema.json", "utf8")));

describe("generated demo tracks", () => {
  it("every family app that exists has a track, and there are more than the hand-made 12", () => {
    expect(ids.length).toBeGreaterThan(60);
    expect(ids.filter((id) => !existsSync(`apps/demos/${id}.demo.json`))).toEqual([]);
    expect(readdirSync("apps/demos").length).toBeGreaterThan(80);
  });
  it("each is valid demo.schema.json and ends with the keep or start fresh caption", () => {
    for (const id of ids) {
      const t = track(id);
      expect(valid(t), `${id}: ${JSON.stringify(valid.errors)}`).toBe(true);
      expect(t.steps.at(-1)).toMatchObject({ do: "caption", text: expect.stringMatching(/Keep the sample data, or start fresh/) });
    }
  });
  it("each plays to its last step and Done, with no console error, then the person is asked keep or fresh", async () => {
    localStorage.setItem(REDUCE_MOTION_KEY, "on");
    const err = vi.spyOn(console, "error").mockImplementation(() => undefined);
    for (const id of ids) {
      const onDone = vi.fn(), t = track(id);
      render(<Replay pkg={apps.get(id)!} track={t} onDone={() => { onDone(); endDemo(); }} />);
      startDemo(id);
      for (let i = 0; i < 80 && !screen.queryByText(/Keep the sample data, or start fresh/); i++) await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Next" })));
      expect(screen.getByText(/Keep the sample data, or start fresh/), id).toBeTruthy();
      await act(async () => void fireEvent.click(screen.getAllByRole("button", { name: "Done" }).at(-1)!));
      expect(onDone, id).toHaveBeenCalledTimes(1);
      expect(demoState().asking, id).toBe(id);
      cleanup();
    }
    expect(err).not.toHaveBeenCalled();
  }, 120_000);
});
