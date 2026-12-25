// Widget picker previews (WID3): the plugin adds a preview layout to every appwidget-provider, once, and touches nothing else.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";
import { afterEach, describe, expect, it } from "vitest";

const { withPreview, patch } = createRequire(import.meta.url)("../plugins/widgetPreview.js") as { withPreview: (x: string) => string; patch: (res: string) => number };
const provider = `<?xml version="1.0"?>\n<appwidget-provider xmlns:android="http://schemas.android.com/apk/res/android" android:minWidth="110dp" />`;
const dirs: string[] = [];
const res = () => { const d = mkdtempSync(join(tmpdir(), "wid3-")); dirs.push(d); mkdirSync(join(d, "xml")); return d; };
afterEach(() => { while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true }); });

describe("widget preview plugin", () => {
  it("adds previewLayout to a provider, once", () => {
    const once = withPreview(provider);
    expect(once).toContain('android:previewLayout="@layout/utopia_widget_preview"');
    expect(withPreview(once)).toBe(once);
  });
  it("leaves a file that is not a provider alone", () => {
    expect(withPreview("<paths />")).toBe("<paths />");
  });
  it("patches provider files, writes the layout, and ignores a project with none", () => {
    const d = res();
    writeFileSync(join(d, "xml", "utopia.xml"), provider);
    writeFileSync(join(d, "xml", "file_paths.xml"), "<paths />");
    expect(patch(d)).toBe(1);
    expect(readFileSync(join(d, "xml", "utopia.xml"), "utf8")).toContain("previewLayout");
    expect(readFileSync(join(d, "xml", "file_paths.xml"), "utf8")).toBe("<paths />");
    expect(existsSync(join(d, "layout", "utopia_widget_preview.xml"))).toBe(true);
    expect(patch(d)).toBe(0);
    expect(patch(join(d, "nothing"))).toBe(0);
  });
  it("gives each widget its own preview", () => {
    const d = res(), names = ["utopia_actions", "utopiapinned", "utopia"];
    for (const n of names) writeFileSync(join(d, "xml", `${n}.xml`), provider);
    expect(patch(d)).toBe(3);
    const shown = names.map((n) => readFileSync(join(d, "layout", `${/@layout\/(\w+)/.exec(readFileSync(join(d, "xml", `${n}.xml`), "utf8"))![1]}.xml`), "utf8"));
    expect(new Set(shown).size).toBe(3);
  });
  it("patches after every other android mod, so expo-widgets has written its provider files", () => {
    const plugin = createRequire(import.meta.url)("../plugins/widgetPreview.js") as (c: object) => { mods?: { android?: Record<string, unknown> } };
    expect(Object.keys(plugin({ name: "x", slug: "x" }).mods?.android ?? {})).toEqual(["finalized"]);
  });
});
