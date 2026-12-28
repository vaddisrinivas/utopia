// A line made of fields nobody filled in shows no "****" and no stray separator (a Business Card with only a name).
// @vitest-environment jsdom
import { render } from "@testing-library/react";
import { expect, it } from "vitest";
import { BASIC_CATALOG_ID, MessageProcessor, basicCatalogSpec } from "@utopia/a2ui";
import { basicRendererCatalog } from "@utopia/kit/catalog/basicCatalog";
import { A2uiSurface } from "@utopia/core/Surface";

const shown = async (value: string, me: object, more: object = {}) => {
  const p = new MessageProcessor({ catalogs: [basicCatalogSpec] });
  p.process([{ version: "1.0", createSurface: { surfaceId: "s", catalogId: BASIC_CATALOG_ID, dataModel: me, components: [{ id: "root", component: "Text", text: { "@call": "formatString", args: { value } }, ...more }] } }] as never);
  const r = render(<A2uiSurface processor={p} surfaceId="s" catalogs={[basicRendererCatalog]} />), out = await new Promise<string>((done) => setTimeout(() => done(r.container.textContent ?? ""), 500));
  r.unmount();
  return out;
};

it.each([
  ["**${/title}** · ${/company}", { title: "", company: "" }, ""],
  ["**${/title}** · ${/company}", { title: "", company: "Acme" }, "Acme"],
  ["**${/title}** · ${/company}", { title: "Chef", company: "" }, "Chef"],
  ["${/title} · **${/company}**", { title: "Chef", company: "" }, "Chef"],
  ["${/title} · ${/company} · met May 2", { title: "", company: "" }, "met May 2"],
  ["${/title} · ${/company}", { title: "Chef", company: "Acme" }, "Chef · Acme"],
])("%s with %o reads %o", async (value, me, want) => expect((await shown(value, me)).trim()).toBe(want));

it("stars a person wrote within a text stay", async () => expect((await shown("${/title} · ${/company}", { title: "Visa ****", company: "" }, { markdown: false })).trim()).toBe("Visa ****"));
