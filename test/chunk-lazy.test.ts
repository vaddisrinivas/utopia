import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// CHUNK1: the startup modules reach markdown-it and the barcode polyfill only through a dynamic import().
const read = (f: string) => readFileSync(f, "utf8");
const STATIC = (mod: string) => new RegExp(`^import(?! type)[^\\n]*["']${mod}["']`, "m");

describe("startup chunking", () => {
  it("kit.tsx loads Markdown lazily", () => {
    const kit = read("packages/core/kit.tsx");
    expect(kit).not.toMatch(STATIC("react-native-markdown-display"));
    expect(kit).toMatch(/import\("\.\/mdView"\)/);
  });
  it("ScanSheet loads the camera and zxing polyfill lazily", () => {
    const sheet = read("packages/kit/ScanSheet.tsx");
    expect(sheet).not.toMatch(STATIC("expo-camera"));
    expect(sheet).not.toMatch(STATIC("@utopia/native/zxing"));
    expect(sheet).toMatch(/import\("\.\/ScanCamera"\)/);
  });
  it("device.ts prints Markdown through a dynamic import, so it does not undo the lazy Markdown chunk", () => {
    const dev = read("packages/native/device.ts");
    expect(dev).not.toMatch(STATIC("react-native-markdown-display"));
    expect(dev).toMatch(/import\("react-native-markdown-display"\)/);
  });
  it("sceneExport.ts loads the three exporters on the first AR export", () => {
    const ex = read("packages/native/sceneExport.ts");
    expect(ex).not.toMatch(STATIC("three/addons/exporters/GLTFExporter.js"));
    expect(ex).not.toMatch(STATIC("three/addons/exporters/USDZExporter.js"));
    expect(ex).toMatch(/import\("three\/addons\/exporters\/GLTFExporter\.js"\)/);
  });
});
