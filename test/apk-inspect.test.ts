// @no-shell
// A release APK resists reverse engineering: minify + shrink are on in the build config, and apk:inspect's rules catch a leaky APK.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
// @ts-expect-error tsx-only script path
import { HERMES_MAGIC, problems } from "../scripts/apk-inspect.mts";

const good = ["AndroidManifest.xml", "classes.dex", "classes2.dex", "assets/index.android.bundle", "res/a.png"];

describe("release build config", () => {
  it("turns on code minify and resource shrink for release builds", () => {
    const plugins = JSON.parse(readFileSync("app.json", "utf8")).expo.plugins as unknown[];
    const props = plugins.find((p) => Array.isArray(p) && p[0] === "expo-build-properties") as [string, { android: Record<string, unknown> }];
    expect(props[1].android.enableMinifyInReleaseBuilds).toBe(true);
    expect(props[1].android.enableShrinkResourcesInReleaseBuilds).toBe(true);
  });
});

describe("apk:inspect rules", () => {
  it("passes a minified APK with a Hermes bundle", () => {
    expect(problems(good, HERMES_MAGIC)).toEqual([]);
  });
  it("fails on shipped source maps and sources", () => {
    expect(problems([...good, "assets/index.android.bundle.map"], HERMES_MAGIC).join()).toMatch(/source maps/);
    expect(problems([...good, "src/App.tsx"], HERMES_MAGIC).join()).toMatch(/source files/);
  });
  it("fails on a text JS bundle or a missing one", () => {
    expect(problems(good, [...Buffer.from("var a=1;")]).join()).toMatch(/readable text/);
    expect(problems(good.filter((e) => !e.includes("bundle")), undefined).join()).toMatch(/no assets\/index/);
  });
  it("fails on something that is not an APK", () => {
    expect(problems(["x.txt"], undefined).join()).toMatch(/no classes\.dex/);
  });
});
