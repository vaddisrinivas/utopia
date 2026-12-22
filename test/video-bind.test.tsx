// @vitest-environment jsdom
// ADR 0085 (R81): Video `playing`, `position`, `duration` and `seek` are bindings between app state and the player.
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BASIC_CATALOG_ID, MessageProcessor, basicCatalogSpec } from "@utopia/a2ui";
import { A2uiSurface } from "@utopia/core/Surface";
import { basicRendererCatalog } from "@utopia/kit/catalog/basicCatalog";
vi.mock("expo", async () => ({ ...(await vi.importActual<object>("expo-modules-core")), requireOptionalNativeModule: () => null, reloadAppAsync: async () => undefined, isRunningInExpoGo: () => false }));
const fake = vi.hoisted(() => {
  const handlers: Record<string, (e: never) => void> = {};
  return { handlers, p: { currentTime: 0, duration: 90, playing: false, timeUpdateEventInterval: 0, play: vi.fn(), pause: vi.fn(), addListener: (n: string, f: (e: never) => void) => { handlers[n] = f; return { remove() {} }; } } };
});
vi.mock("expo-video", async (orig) => ({ ...(await orig<object>()), useVideoPlayer: (_u: string, init?: (p: unknown) => void) => (init?.(fake.p), fake.p) }));
afterEach(() => { cleanup(); vi.clearAllMocks(); fake.p.currentTime = 0; });

function mount(video: object, dataModel: object) {
  const processor = new MessageProcessor({ catalogs: [basicCatalogSpec] });
  processor.process([{ version: "1.0", createSurface: { surfaceId: "s", catalogId: BASIC_CATALOG_ID, components: [{ id: "root", component: "Video", url: "file:///a.mp4", ...video }], dataModel } }]);
  const ui = <A2uiSurface processor={processor} surfaceId="s" catalogs={[basicRendererCatalog]} onAction={vi.fn()} />;
  const r = render(ui);
  const set = (path: string, v: unknown) => { processor.process([{ version: "1.0", updateDataModel: { surfaceId: "s", path, value: v } }]); act(() => r.rerender(ui)); };
  const read = (path: string) => (processor as unknown as { getSurface?: (id: string) => { data?: Record<string, unknown> } }).getSurface?.("s")?.data?.[path.slice(1)];
  return { set, read };
}
const bind = { playing: { "@path": "/playing" }, position: { "@path": "/pos" }, seek: { "@path": "/seek" }, duration: { "@path": "/dur" } };

describe("Video binding", () => {
  it("a changed seek moves the player", () => {
    const m = mount(bind, { playing: false, pos: 0, seek: 0 });
    m.set("/seek", 42);
    expect(fake.p.currentTime).toBe(42);
  });
  it("a negative or non-numeric seek is ignored", () => {
    const m = mount(bind, { seek: 0 });
    m.set("/seek", "abc");
    expect(fake.p.currentTime).toBe(0);
    m.set("/seek", -5);
    expect(fake.p.currentTime).toBe(0);
  });
  it("playing true plays and false pauses", () => {
    const m = mount(bind, { playing: false });
    m.set("/playing", true);
    expect(fake.p.play).toHaveBeenCalled();
    m.set("/playing", false);
    expect(fake.p.pause).toHaveBeenCalled();
  });
  it("the player writes position, playing and duration back", () => {
    const m = mount(bind, { playing: false, pos: 0 });
    fake.handlers.timeUpdate({ currentTime: 7.5 } as never);
    fake.handlers.playingChange({ isPlaying: true } as never);
    fake.handlers.sourceLoad({ duration: 90 } as never);
    expect(m.read("/pos")).toBe(7.5);
    expect(m.read("/playing")).toBe(true);
    expect(m.read("/dur")).toBe(90);
  });
});
