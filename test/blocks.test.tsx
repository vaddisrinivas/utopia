// @vitest-environment jsdom
// Custom building blocks (docs/design/component-packs.md): component packs kept as data, expanded into built-in components before render.
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import home from "./fixtures/a2ui-home.json";
import { BASIC_CATALOG_ID, MessageProcessor, basicCatalogSpec, parseScreenFile } from "../src/a2ui";
import { basicRendererCatalog } from "../src/renderer/basicCatalog";
import { A2uiSurface } from "../src/renderer/Surface";
import { BUILTIN_PACKS, blockMap, blockProblems, blocksProblems, expandComponents, expandMessages } from "../src/renderer/blocks";
import { utopiaCatalogSpec, type UtopiaPackage } from "../packages/runtime/package";
import { checkV1 as check } from "./support/v1";

afterEach(cleanup);
const known = utopiaCatalogSpec.components;

const cards = {
  id: "cards", name: "Card blocks",
  blocks: {
    Panel: { root: "c", props: ["title"], slots: ["body"], components: [
      { id: "c", component: "Card", child: "col" },
      { id: "col", component: "Column", children: ["h", "b"] },
      { id: "h", component: "Text", text: { $prop: "title" } },
      { id: "b", component: "Column", children: [{ $slot: "body" }] },
    ] },
  },
};

describe("blockMap", () => {
  it("resolves a built-in pack by id and an inline pack", () => {
    const map = blockMap(["layout", cards]);
    expect(Object.keys(map).sort()).toEqual(["Field", "Panel"]);
    expect(map.Field).toBe(BUILTIN_PACKS.layout.blocks.Field);
    expect(blockMap(undefined)).toEqual({});
    expect(blockMap(["nope", { id: "x" }])).toEqual({}); // unknown id and a pack with no blocks are left out
  });
});

describe("expandComponents", () => {
  const blocks = blockMap([cards, "layout"]);
  it("expands a block instance into built-in components, the root taking the instance id", () => {
    const out = expandComponents([{ id: "root", component: "Panel", title: "Today", slots: { body: "list" } }], blocks) as Record<string, unknown>[];
    expect(out.map((d) => [d.id, d.component])).toEqual([
      ["root", "Card"], ["root__col", "Column"], ["root__h", "Text"], ["root__b", "Column"],
    ]);
    expect(out[0].child).toBe("root__col"); // internal refs remapped
    expect(out[1].children).toEqual(["root__h", "root__b"]);
    expect(out[2].text).toBe("Today"); // $prop filled
    expect(out[3].children).toEqual(["list"]); // $slot filled with the surface component the app named
  });

  it("fills a prop with whatever the app passes, bindings included, and drops a hole with nothing behind it", () => {
    const out = expandComponents([{ id: "r", component: "Field", label: { "@path": "/n" } }], blocks) as Record<string, unknown>[];
    expect(out.find((d) => d.id === "r__l")!.text).toEqual({ "@path": "/n" });
    expect(out.find((d) => d.id === "r__v")!.text).toBeUndefined(); // value not passed → key dropped
  });

  it("carries the instance weight and accessibility onto the root, and leaves non-blocks alone", () => {
    const out = expandComponents([
      { id: "r", component: "Field", label: "A", value: "B", weight: 2, "@accessibility": { label: "row" } },
      { id: "plain", component: "Text", text: "x" },
    ], blocks) as Record<string, unknown>[];
    const root = out.find((d) => d.id === "r")!;
    expect([root.weight, root["@accessibility"]]).toEqual([2, { label: "row" }]);
    expect(out.find((d) => d.id === "plain")).toEqual({ id: "plain", component: "Text", text: "x" });
  });

  it("leaves messages untouched when the app declares no blocks", () => {
    const msgs = parseScreenFile(home).messages;
    expect(expandMessages(msgs, {})).toBe(msgs);
  });
});

describe("blockProblems / blocksProblems", () => {
  it("accepts a sound pack", () => {
    expect(blockProblems(cards, known)).toEqual([]);
    expect(blocksProblems(["layout", cards], known)).toEqual([]);
  });
  it("names each problem", () => {
    expect(blockProblems({ id: "X", blocks: {} }, known)[0]).toMatch(/id must be lowercase/);
    expect(blockProblems({ id: "p", name: "P", blocks: { Row: { root: "a", components: [{ id: "a", component: "Text" }] } } }, known))
      .toContain('blocks p.Row: "Row" is a built-in component; pick another name');
    expect(blockProblems({ id: "p", name: "P", blocks: { Good: { root: "a", components: [{ id: "a", component: "Nope" }] } } }, known)[0])
      .toMatch(/isn't a built-in component/);
    expect(blockProblems({ id: "p", name: "P", blocks: { Good: { root: "zzz", components: [{ id: "a", component: "Text" }] } } }, known)[0])
      .toMatch(/root must name one of its components/);
    expect(blocksProblems("layout", known)).toEqual(["blocks must be a list"]);
    expect(blocksProblems(["ghost"], known)).toEqual(['blocks: "ghost" isn\'t a built-in pack']);
  });
});

const app = (blocks: unknown, comp: object[]): UtopiaPackage => ({
  name: "Demo", description: "", utopia: { v: 1, id: "demo", blocks } as never,
  messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: "https://utopia.dev/catalog/v1", dataModel: { n: "Hi" }, components: comp } } as never],
});

describe("check() with blocks", () => {
  it("passes an app that uses a block, and the block's references resolve after expansion", () => {
    const p = app([cards], [
      { id: "root", component: "Panel", title: "Today", slots: { body: "label" } },
      { id: "label", component: "Text", text: { "@path": "/n" } },
    ]);
    expect(check(p)).toEqual([]);
  });
  it("reports a malformed pack and an unknown block component", () => {
    expect(check(app([{ id: "Bad", blocks: {} }], [{ id: "root", component: "Text", text: "x" }])).some((e) => /id must be lowercase/.test(e))).toBe(true);
    expect(check(app([], [{ id: "root", component: "Panel", title: "x" }])).some((e) => /Panel/.test(e))).toBe(true); // used but not declared
  });
});

describe("rendering", () => {
  it("renders the expanded built-in components", () => {
    const msgs = expandMessages([
      { version: "1.0", createSurface: { surfaceId: "s", catalogId: BASIC_CATALOG_ID, dataModel: { n: "World" }, components: [
        { id: "root", component: "Panel", title: "Hello", slots: { body: "echo" } },
        { id: "echo", component: "Text", text: { "@path": "/n" } },
      ] } },
    ], blockMap([cards]));
    const processor = new MessageProcessor({ catalogs: [basicCatalogSpec] });
    expect(processor.process(msgs)).toEqual([]);
    render(<A2uiSurface processor={processor} surfaceId="s" catalogs={[basicRendererCatalog]} />);
    expect(screen.getByText("Hello")).toBeTruthy();
    expect(screen.getByText("World")).toBeTruthy();
  });
});
