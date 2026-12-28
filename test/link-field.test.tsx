// @vitest-environment jsdom
// The box for a pasted link corrected "http" to "HTTP": it was a field for prose.
import { cleanup, render } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { afterEach, expect, it } from "vitest";
import { AppView } from "@utopia/core/AppView";
import { AppRuntime } from "@utopia/runtime/runtime";
import { CATALOG_ID } from "@utopia/runtime/package";
import { parseV1 } from "./support/v1";
import "../src/shell/host";

const show = (components: object[], dataModel: object = {}) => render(<AppView runtime={new AppRuntime(parseV1({ name: "T", description: "t", utopia: { v: 1, id: "t" }, messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: CATALOG_ID, dataModel, components } }] }), undefined, { save: () => undefined, toast: () => undefined })} />);
afterEach(cleanup);
const box = JSON.parse(readFileSync("apps/system/discover.utopia.json", "utf8")).messages.flatMap((m: { createSurface: { components: { id: string }[] } }) => m.createSurface.components).find((c: { id: string }) => c.id === "linkField");

it("Discover's link box corrects nothing, makes no capitals, and still takes a whole file of several lines", () => {
  const { container } = show([{ ...box, id: "root", action: undefined, value: { "@path": "/link" } }], { link: "name: A\nid: b" });
  const el = container.querySelector("textarea")!;
  expect(el.value).toBe("name: A\nid: b");
  expect([el.getAttribute("autocapitalize"), el.getAttribute("autocorrect")]).toEqual(["none", "off"]);
});
