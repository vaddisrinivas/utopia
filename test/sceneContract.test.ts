// CA3 (ADR 0072): Scene3D/ARScene take `scene`, a SceneDoc inline; the Fitness AR form check carries one.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { validateScene } from "../packages/scene";

describe("scene prop", () => {
  it("fitness ARScene def.scene is a non-empty, valid SceneDoc", () => {
    const app = JSON.parse(readFileSync("apps/fitness.utopia.json", "utf8"));
    const def = app.messages.flatMap((m: { createSurface?: { components?: unknown[] } }) => m.createSurface?.components ?? []).find((c: { id?: string }) => c.id === "far");
    expect(def.component).toBe("ARScene");
    expect(def.scene.entities.length).toBeGreaterThan(0);
    expect(validateScene(def.scene)).toEqual({ ok: true, errors: [] });
  });
});
