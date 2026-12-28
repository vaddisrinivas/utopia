// The add form puts a hint and the button after it on one line. In German, Money's button ("Mehr: Datum, wer bezahlt hat, Konto") left the hint 35 points on a phone, one syllable a line.
// @vitest-environment jsdom
import { render } from "@testing-library/react";
import { expect, it } from "vitest";
import { MessageProcessor, basicCatalogSpec, BASIC_CATALOG_ID } from "@utopia/a2ui";
import { basicRendererCatalog } from "@utopia/kit/catalog/basicCatalog";
import "@utopia/kit/components/form";
import { A2uiSurface } from "@utopia/core/Surface";

it("a hint beside a long button may take a line of its own, and never starts from no width", async () => {
  const p = new MessageProcessor({ catalogs: [basicCatalogSpec] }), press = (name: string) => ({ event: { name } });
  p.process([{ version: "1.0", createSurface: { surfaceId: "add", catalogId: BASIC_CATALOG_ID, dataModel: {}, components: [
    { id: "root", component: "Column", children: ["hint", "more", "save"] },
    { id: "hint", component: "Text", variant: "caption", text: "Keine Kategorie gewählt" },
    { id: "more", component: "Button", child: "more_t", action: press("all_fields") }, { id: "more_t", component: "Text", text: "Mehr: Datum, wer bezahlt hat, Konto" },
    { id: "save", component: "Button", child: "save_t", action: press("save") }, { id: "save_t", component: "Text", text: "Sichern" },
  ] } }] as never);
  const r = render(<A2uiSurface processor={p} surfaceId="add" catalogs={[basicRendererCatalog]} />);
  let hold: HTMLElement | null = await r.findByText("Keine Kategorie gewählt");
  while (hold && getComputedStyle(hold.parentElement!).flexWrap !== "wrap") hold = hold.parentElement === document.body ? null : hold.parentElement;
  expect(hold, "a line that wraps").not.toBeNull();
  expect(hold!.parentElement!.textContent).toBe("Keine Kategorie gewähltMehr: Datum, wer bezahlt hat, Konto");
  expect(getComputedStyle(hold!).flexBasis).toBe("200px");
});
