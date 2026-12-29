// @vitest-environment jsdom
// PROOF-N1 part 2: a row shows its photo (and nothing when it has none), a typed choice stays pickable, an all-zero chart says so.
import { render, screen } from "@testing-library/react";
import { readFileSync, readdirSync } from "node:fs";
import { createElement } from "react";
import { describe, expect, it, vi } from "vitest";
import { AppView } from "@utopia/core/AppView";
import { CATALOG_ID } from "@utopia/runtime/package";
import { AppRuntime } from "@utopia/runtime/runtime";
import { parseV1 as parsePackage } from "./support/v1";

// jsdom loads no pictures, so expo-image draws an empty box there: stand in a plain img
vi.mock("expo-image", async (orig) => ({ ...(await orig<object>()), Image: (p: { source: { uri: string }; accessibilityLabel: string }) => createElement("img", { src: p.source.uri, alt: p.accessibilityLabel }) }));
const show = (dataModel: object, block: object) => {
  const pkg = parsePackage({ name: "T", description: "t", utopia: { v: 1, id: "t", permissions: [], hosts: [], actions: {} },
    messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: CATALOG_ID, dataModel, components: [{ id: "root", component: "Column", children: ["b"] }, { id: "b", ...block }] } }] });
  return render(<AppView runtime={new AppRuntime(pkg, undefined, { save: () => undefined, native: async () => undefined })} />);
};

describe("PROOF-N1 part 2", () => {
  it("a row with a photo shows it with its name; a row without, or with an undeclared host, draws nothing", () => {
    const { container } = show({ rows: [{ id: "1", name: "Ada", photo: "data:image/png;base64,iVBORw0KGgo=" }, { id: "2", name: "Bo", photo: "" }, { id: "3", name: "Cy", photo: "https://example.com/a.png" }] },
      { component: "List", children: { path: "/rows" }, item: { title: "name", image: "photo" } });
    expect(screen.getAllByRole("img").map((i) => i.getAttribute("alt"))).toEqual(["Ada"]);
    expect(container.innerHTML).not.toContain("example.com");
  });
  it("a value that is not among the choices is still shown, selected", () => {
    show({ v: ["Bakery"] }, { component: "ChoicePicker", value: { "@path": "/v" }, options: [{ label: "Meat", value: "Meat" }] });
    expect(screen.getByRole("radio", { name: /Bakery/ }).getAttribute("aria-checked")).toBe("true");
  });
  it("a choice never made (its value is a list of nothing) adds no choice called null", () => {
    show({ v: [null] }, { component: "ChoicePicker", value: { "@path": "/v" }, options: [{ label: "Meat", value: "Meat" }] });
    expect(screen.getAllByRole("radio").map((r) => [r.textContent, r.getAttribute("aria-checked")])).toEqual([["Meat", "false"]]);
  });
  it("a chart of nothing but zeros is a sentence", () => {
    show({ rows: [{ label: "2026-12-01", value: 0 }, { label: "2026-12-02", value: 0 }] }, { component: "Plot", data: { "@path": "/rows" } });
    expect(screen.getByText("Nothing to chart yet")).toBeTruthy();
  });
  it("a number marked as not adding up is never summed", () => {
    const bad = readdirSync("specs/apps").flatMap((f) => {
      const s = JSON.parse(readFileSync(`specs/apps/${f}`, "utf8")), app = JSON.parse(readFileSync(`apps/${f.replace(".spec.json", "")}.utopia.json`, "utf8"));
      const flat = new Set((s.variant.fields ?? []).filter((x: { sum?: boolean }) => x.sum === false).map((x: { key: string }) => x.key)), drawn = JSON.stringify([app.messages, app.utopia.widget]);
      // /view/per is one bar per row (by its title), so nothing is added up there; percurrency's /view/each adds one currency to itself (455e38320)
      return Object.entries(app.utopia.data?.computed ?? {}).filter(([p, c]) => p !== "/view/per" && !(p === "/view/each" && s.variant.with?.includes("percurrency")) && drawn.includes(`"${p}"`) && /"@call":"(sum|groupSum|daily)"/.test(JSON.stringify(c)) && flat.has((c as { args?: { field?: string } }).args?.field)).map(([p]) => `${f}: ${p}`);
    });
    expect(bad).toEqual([]);
  });
});

describe("one rule for the app-maker and the spec build", () => {
  it("an app made from a spec with a photo and a face is the same either way, and both draw them", async () => {
    const { compose } = await import("@utopia/ai/family");
    // @ts-expect-error tsx-only script path
    const { makeApp } = await import("../scripts/spec-build.mts");
    const variant = { family: "inventory", id: "t", name: "T", icon: "star", color: "#000000", desc: "d", item: "thing", items: "things", with: ["photo"], face: "name",
      fields: [{ key: "name", label: "Name", type: "text" }, { key: "kind", label: "Kind", type: "choice", options: ["A", "B"] }], seed: [{ name: "Ada", kind: "A" }] };
    const made = compose(variant as never);
    expect(made.messages).toEqual(makeApp({ spec: "1", variant: variant as never }, true).messages); // whole: the build then takes away what nothing shows (test/shown-parts.test.ts)
    const json = JSON.stringify(made.messages);
    for (const part of ['"image":"photo"', '"avatar":"name"', '"ChoicePicker"', '"@path":"/view/chart"']) expect(json).toContain(part);
  });
});
