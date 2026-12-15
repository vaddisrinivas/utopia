// @vitest-environment jsdom
import { cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AppView } from "../src/renderer/AppView";
import { CATALOG_ID } from "../packages/runtime/package";
import { parseV1 as parsePackage } from "./support/v1";
import { AppRuntime } from "../packages/runtime/runtime";

const { destroy, loadAnimation } = vi.hoisted(() => { const destroy = vi.fn(); return { destroy, loadAnimation: vi.fn(() => ({ destroy })) }; });
vi.mock("lottie-web/build/player/lottie_light", () => ({ default: { loadAnimation } }));

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.clearAllMocks(); });

const show = (hosts: string[]) => {
  const pkg = parsePackage({
    name: "T", description: "t", utopia: { v: 1, id: "t", permissions: ["web"], hosts },
    messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: CATALOG_ID, dataModel: {}, components: [{ id: "root", component: "Column", children: ["l"] }, { id: "l", component: "Lottie", url: "https://a.test/x.json", size: 100 }] } }],
  });
  return render(<AppView runtime={new AppRuntime(pkg, undefined, { save: () => undefined, native: async () => undefined })} />);
};

describe("Lottie on the web", () => {
  it("plays fetched JSON with the light SVG player and destroys it on unmount", async () => {
    const f = vi.fn(async () => ({ json: async () => ({ v: "5", layers: [] }) }));
    vi.stubGlobal("fetch", f);
    const { unmount } = show(["a.test"]);
    await waitFor(() => expect(loadAnimation).toHaveBeenCalledTimes(1));
    expect(loadAnimation).toHaveBeenCalledWith(expect.objectContaining({ renderer: "svg", loop: true, animationData: { v: "5", layers: [] } }));
    expect(f).toHaveBeenCalledWith("https://a.test/x.json", expect.objectContaining({ signal: expect.anything() })); // net timeouts (ADR 0063)
    unmount();
    expect(destroy).toHaveBeenCalled();
  });
  it("does not fetch or play from a host the app didn't declare", () => {
    const f = vi.fn();
    vi.stubGlobal("fetch", f);
    show(["b.test"]);
    expect(f).not.toHaveBeenCalled();
    expect(loadAnimation).not.toHaveBeenCalled();
  });
});
