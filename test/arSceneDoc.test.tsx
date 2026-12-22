// @vitest-environment jsdom
// The scene document an app ships on Scene3D/ARScene (CA3, ADR 0048) reaches the native AR modal as a non-empty `scene` string.
import { cleanup, render } from "@testing-library/react";
import { readFileSync } from "fs";
import { afterEach, describe, expect, it, vi } from "vitest";

const seen: { doc?: unknown }[] = [];
vi.mock("@utopia/kit/components/scene3dBar", () => ({ DrawScene: () => null, Scene3DBar: (p: { doc?: unknown }) => { seen.push(p); return null; } }));
import { arSceneJson } from "@utopia/kit/components/arNative";
import { DRAW } from "@utopia/kit/components/draw";
import type { NodeApi } from "@utopia/core/Surface";

afterEach(cleanup);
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
});
