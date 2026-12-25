// @vitest-environment jsdom
// The scene document an app ships on Scene3D/ARScene (CA3, ADR 0048) reaches the native AR modal as a non-empty `scene` string.
import { render } from "@testing-library/react";
import { readFileSync } from "fs";
import { describe, expect, it, vi } from "vitest";

const seen: { doc?: unknown }[] = [];
vi.mock("@utopia/kit/components/scene3dBar", () => ({ DrawScene: () => null, Scene3DBar: (p: { doc?: unknown }) => { seen.push(p); return null; } }));
import { arSceneJson } from "@utopia/kit/components/arNative";
import { DRAW } from "@utopia/kit/components/draw";
import type { NodeApi } from "@utopia/core/Surface";

const find = (o: unknown): Record<string, unknown> | undefined => {
  if (Array.isArray(o)) for (const x of o) { const r = find(x); if (r) return r; }
  else if (o && typeof o === "object") { const r = o as Record<string, unknown>; if (r.component === "ARScene" && r.scene) return r; for (const v of Object.values(r)) { const f = find(v); if (f) return f; } }
  return undefined;
};

describe("Scene3D passes its scene document to the AR modal", () => {
  it("Fitness' form check ships a scene, and the modal's scene string is non-empty", () => {
    const def = find(JSON.parse(readFileSync("apps/fitness.utopia.json", "utf8")))!;
    expect(def).toBeTruthy();
    const node = { resolve: (v: unknown) => v, style: {}, a11y: {}, dispatch: () => {}, write: () => {} } as unknown as NodeApi;
    const S = DRAW.Scene3D;
    render(<S def={{ ...def, id: "s", component: "Scene3D", viewInRoom: true }} node={node} />);
    const doc = seen.at(-1)?.doc as { entities: unknown[] };
    expect(doc?.entities.length).toBeGreaterThan(0);
    expect(arSceneJson(doc as never).length).toBeGreaterThan(2);
  });
  it("a scene with a sound in it opens on the web and plays nothing", () => {
    const made = vi.fn();
    vi.stubGlobal("Audio", made); vi.stubGlobal("AudioContext", made);
    const scene = { version: 1, mode: "ar", assets: [{ id: "ping", type: "audio", uri: "file:///ping.wav" }], anchors: [{ id: "w", kind: "world" }], entities: [{ id: "bell", kind: "audio", asset: "ping", parent: "w", components: { audio: { loop: true } } }] };
    const node = { resolve: (v: unknown) => v, style: {}, a11y: {}, dispatch: () => {}, write: () => {} } as unknown as NodeApi, S = DRAW.Scene3D;
    render(<S def={{ id: "s", component: "Scene3D", nodes: [], viewInRoom: true, scene }} node={node} />);
    expect((seen.at(-1)?.doc as { entities: unknown[] }).entities).toHaveLength(1);
    expect(made).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
  it("a scene you can turn is a button with a name", () => {
    const node = { resolve: (v: unknown) => v, style: {}, a11y: {}, dispatch: () => {}, write: () => {} } as unknown as NodeApi, S = DRAW.Scene3D;
    const { getByRole, rerender } = render(<S def={{ id: "s", component: "Scene3D", nodes: [], camera: { kind: "orbit" } }} node={node} />);
    expect(getByRole("button", { name: "3D view" })).toBeTruthy();
    rerender(<S def={{ id: "s", component: "Scene3D", nodes: [], camera: { kind: "orbit" } }} node={{ ...node, a11y: { "aria-label": "Lamp" } }} />);
    expect(getByRole("button", { name: "Lamp" })).toBeTruthy();
  });
});
