// @vitest-environment jsdom
// Optional parts (ADR 0208): one that is missing or fails to load says one sentence in its own place, and everything else goes on.
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { parseScene } from "@utopia/blocks/scene3d";
import type { Call } from "@utopia/native/registry";

const here = vi.hoisted(() => ({ phone: false }));
const SAID = "This part couldn't open. The rest still works", broken = () => { throw new Error("this part is broken"); };
vi.mock("@utopia/util/platform", async (orig) => ({ ...(await orig<object>()), isWeb: () => !here.phone, isAndroid: () => here.phone, pick: (m: { android?: unknown }, other: unknown) => (here.phone ? m.android ?? other : other) })); // a phone app, once the files are read
afterEach(() => { cleanup(); here.phone = false; vi.doUnmock("../src/parts/ar/ops"); vi.doUnmock("../src/parts/ar/view"); vi.doUnmock("../src/parts/ar/screen"); vi.resetModules(); });
const parts = async () => (await import("@utopia/native/catalog"), await import("../src/parts"), (here.phone = true), import("@utopia/native/registry")); // read again for each case, as a start does
const call = (kind: string) => ({ kind, args: {}, a: {}, text: "", web: false, app: "t" }) as Call;
const scene = () => parseScene({ nodes: [{ id: "a", kind: "box" }], viewInRoom: true }, {});
const bar = async (list = true) => {
  if (list) await import("../src/parts");
  const { Scene3DBar } = await import("@utopia/kit/components/scene3dBar");
  here.phone = true;
  render(<><p>the rest of the app</p><Scene3DBar scene={scene()} still={false} hosts={[]} engine={{ current: {} as never }} onProblem={() => undefined} /></>);
};

it("a part whose code fails to load answers with one sentence; the other part still runs", async () => {
  vi.doMock("../src/parts/ar/ops", broken);
  const { natives, NATIVE } = await parts();
  expect(NATIVE.arStart).toBe("ar");
  await expect(natives.get("arStart")!.run!(call("arStart"))).rejects.toThrow(SAID);
  await expect(natives.get("smsCode")!.run!(call("smsCode"))).rejects.toThrow("Reading codes from texts needs the newest Utopia app"); // its own answer: no native half here
});
it("what a part itself says when it refuses is passed on as it is", async () => {
  vi.doMock("../src/parts/ar/ops", () => ({ run: async () => { throw new Error("model a.glb is 40 MB; the limit is 25 MB"); } }));
  const { natives } = await parts();
  await expect(natives.get("arStart")!.run!(call("arStart"))).rejects.toThrow("the limit is 25 MB");
});
it("a 3D scene keeps its button, for the phone's own viewer, when the AR part doesn't load", async () => {
  vi.doMock("../src/parts/ar/view", broken);
  await bar();
  await new Promise((r) => setTimeout(r, 50));
  expect(screen.getAllByText("View in your room")).toHaveLength(1);
  expect(screen.getByText("the rest of the app")).toBeTruthy();
});
it("without the list of parts (a page of another kind) the scene still draws its buttons", async () => {
  await bar(false);
  await new Promise((r) => setTimeout(r, 50));
  expect(screen.getAllByText("View in your room")).toHaveLength(1);
});
it("an AR screen that fails shows the sentence under the scene, and the app goes on", async () => {
  vi.spyOn(console, "error").mockImplementation(() => undefined); // React says what it caught
  vi.doMock("../src/parts/ar/view", () => ({ arSupport: async () => "ready" }));
  vi.doMock("../src/parts/ar/screen", () => ({ default: () => broken() }));
  await bar();
  await new Promise((r) => setTimeout(r, 50)); // the phone has said that it can
  fireEvent.click(screen.getByText("View in your room"));
  await waitFor(() => expect(screen.getByText(SAID)).toBeTruthy());
  expect(screen.getByText("the rest of the app")).toBeTruthy();
});
it("the AR view loads only for a scene that asks for View in your room", async () => {
  const { setLoads } = await import("@utopia/util/loadPort"), arView = vi.fn(async () => ({ arSupport: async () => "no" as const }));
  const { Scene3DBar } = await import("@utopia/kit/components/scene3dBar");
  setLoads({ arView });
  here.phone = true;
  const show = (viewInRoom: boolean) => render(<Scene3DBar scene={parseScene({ nodes: [{ id: "a", kind: "box" }], viewInRoom }, {})} still={false} hosts={[]} engine={{ current: {} as never }} onProblem={() => undefined} />);
  show(false);
  await new Promise((r) => setTimeout(r, 50));
  expect(arView).not.toHaveBeenCalled();
  show(true);
  await waitFor(() => expect(arView).toHaveBeenCalledTimes(1));
});
it("a part that comes back empty, as a phone answers for a file that failed, says the sentence too", async () => {
  vi.doMock("../src/parts/ar/ops", () => ({ run: undefined }));
  const { natives } = await parts();
  await expect(natives.get("arStart")!.run!(call("arStart"))).rejects.toThrow(SAID);
});
