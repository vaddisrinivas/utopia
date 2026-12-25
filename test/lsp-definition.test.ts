// Go to definition (packages/tools/lsp.ts): which strings of an app file point at an action or a component, and which do not.
import { describe, expect, it } from "vitest";
import { definition, open } from "@utopia/tools/lsp";

const text = JSON.stringify({
  utopia: { actions: { save: [], tick: [] }, schedules: [{ run: "tick" }] },
  messages: [{ createSurface: { components: [
    { id: "root", component: "Column", children: ["a"] },
    { id: "a", component: "Button", child: "b", action: { event: { name: "save" } }, componentId: "c", trigger: "d", content: "e", name: "save", label: "root" },
    { id: "b" }, { id: "c" }, { id: "d" }, { id: "e" },
    { id: "f", run: "nothing", call: "save", child: "nowhere", n: 1 },
  ] } }],
});
const goes = (needle: string, src = text, uri?: string) => {
  const doc = open(src, uri), found = definition(doc, doc.positionAt(src.indexOf(needle) + needle.indexOf(":") + 2));
  return found ? doc.getText(found.range) : null;
};

describe("definition", () => {
  it.each([
    ['{"name":"save"', /^"save":\[\]$/],
    ['"call":"save"', /^"save":\[\]$/],
    ['"run":"tick"', /^"tick":\[\]$/],
    ['"children":["a"', /^"a"$/],
    ['"child":"b"', /^"b"$/],
    ['"componentId":"c"', /^"c"$/],
    ['"trigger":"d"', /^"d"$/],
    ['"content":"e"', /^"e"$/],
  ])("%s goes to what it names", (needle, to) => {
    const at = needle === '{"name":"save"' ? '"name":"save"}' : needle === '"children":["a"' ? 'n":["a"' : needle;
    expect(goes(at)).toMatch(to);
  });
  it("goes nowhere from a name that is not there, a key that names nothing, a number, or a YAML file", () => {
    for (const needle of ['"child":"nowhere"', '"run":"nothing"', '"label":"root"', '"name":"save","label"', '"n":1']) expect(goes(needle), needle).toBeNull();
    expect(goes('"call":"save"', text, "file:///a.yaml")).toBeNull();
    expect(definition(open(""), { line: 0, character: 0 })).toBeNull();
  });
});
