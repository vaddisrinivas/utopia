// @vitest-environment jsdom
// The one check before an app reaches outside itself (packages/runtime/perms.ts `authorise`).
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MessageProcessor } from "@utopia/a2ui";
import { NOTION_CATALOG_ID, NOTION_COMPONENT_TYPES } from "@utopia/blocks/notionCatalog";
import { toA2ui } from "@utopia/blocks/toA2ui";
import type { Block } from "@utopia/blocks/notion";
import { run } from "@utopia/runtime/capabilities";
import { authorise, perms } from "@utopia/runtime/perms";
import { putPolicy } from "./support/policy";
import "./stubs/layout";

const open = vi.hoisted(() => vi.fn());
vi.mock("react-native", async (orig) => { const rn = await orig<typeof import("react-native")>(); return { ...rn, Linking: { ...rn.Linking, openURL: open } }; });
afterEach(() => { cleanup(); open.mockClear(); putPolicy(null); });

const meta = { id: "a", permissions: ["web"] } as never;
const openUrl = async (url: unknown) => {
  const exec = vi.fn();
  const r = await run({ cap: "device.openUrl", args: url, caller: { kind: "app", id: "a" }, meta, exec });
  return { ok: r.ok, ran: exec.mock.calls.length, text: r.text };
};

describe("openUrl", () => {
  it("opens web, mail, phone and UPI pay links, as a string or as {url}", async () => {
    for (const u of ["https://maps.google.com/?q=1", "http://example.org", "mailto:a@b.co", "tel:+911", "upi://pay?pa=shop@upi"]) {
      expect(await openUrl(u), u).toMatchObject({ ok: true, ran: 1 });
      expect(await openUrl({ url: u }), u).toMatchObject({ ok: true, ran: 1 });
    }
  });
  it("opens no other kind of address", async () => {
    for (const u of ["utopia://run/x", "file:///etc/passwd", "javascript:alert(1)", "intent://x", "sms:+911", "/app/x", "", undefined]) expect(await openUrl(u), String(u)).toMatchObject({ ok: false, ran: 0 });
  });
  it("keeps to the administrator's hosts for web links", async () => {
    expect(putPolicy({ hosts: ["example.org"] })).toBe("");
    expect(await openUrl("https://elsewhere.net/")).toMatchObject({ ok: false, ran: 0 });
    expect(await openUrl("https://www.example.org/")).toMatchObject({ ok: true, ran: 1 });
    expect(await openUrl("mailto:a@b.co")).toMatchObject({ ok: true, ran: 1 });
  });
});

describe("authorise is the whole check", () => {
  it("what the app declared, then the switch in Settings, then the call budget", () => {
    expect(authorise("a", "openUrl", "https://a.example/", { meta: { permissions: [] } as never })).toBe("needs a permission: web");
    perms.allow("a", "web", false);
    expect(authorise("a", "openUrl", "https://a.example/", { meta })).toBe("may not use web: turn it on in Settings");
    perms.allow("a", "web", true);
    const said = Array.from({ length: 21 }, () => authorise("a", "speak", "hi", { meta }));
    expect([said[19], said[20]]).toEqual([null, "is doing that too often"]);
  });
});

describe("links in Notion text", () => {
  it("open only web, mail and phone links", async () => {
    const { A2uiSurface } = await import("@utopia/core/Surface");
    const { utopiaRendererCatalog } = await import("@utopia/kit/catalog/utopiaCatalog");
    const { utopiaCatalogSpec } = await import("@utopia/runtime/package");
    const link = (content: string, url: string) => ({ type: "text", text: { content, link: { url } }, annotations: { bold: false, italic: false, strikethrough: false, underline: false, code: false, color: "default" }, plain_text: content, href: url });
    const block = { object: "block", id: "b", has_children: false, archived: false, type: "paragraph", paragraph: { color: "default", rich_text: [link("web", "https://a.example/"), link("own", "utopia://run/x"), link("file", "file:///etc/passwd")] } } as never as Block;
    const tree = toA2ui([block]), spec = { ...utopiaCatalogSpec, id: NOTION_CATALOG_ID, components: new Set([...utopiaCatalogSpec.components, ...NOTION_COMPONENT_TYPES]) };
    const processor = new MessageProcessor({ catalogs: [spec] });
    processor.process([{ version: "1.0", createSurface: { surfaceId: "s", catalogId: NOTION_CATALOG_ID, components: [{ id: "root", component: "Column", children: tree.root }, ...tree.components], dataModel: {} } }] as never);
    render(createElement(A2uiSurface, { processor, surfaceId: "s", catalogs: [{ ...utopiaRendererCatalog, id: NOTION_CATALOG_ID }], onAction: vi.fn() }));
    for (const l of ["web", "own", "file"]) fireEvent.click(screen.getByText(l));
    expect(open.mock.calls.map((c) => c[0])).toEqual(["https://a.example/"]);
  });
});

describe("links a component offers", () => {
  it("a link card keeps to the administrator's hosts", async () => {
    const { A2uiSurface } = await import("@utopia/core/Surface");
    const { utopiaRendererCatalog } = await import("@utopia/kit/catalog/utopiaCatalog");
    const { utopiaCatalogSpec, CATALOG_ID } = await import("@utopia/runtime/package");
    expect(putPolicy({ hosts: ["example.org"] })).toBe("");
    const processor = new MessageProcessor({ catalogs: [utopiaCatalogSpec] });
    processor.process([{ version: "1.0", createSurface: { surfaceId: "s", catalogId: CATALOG_ID, components: [{ id: "root", component: "Column", children: ["no", "yes"] }, { id: "no", component: "Media", url: "https://elsewhere.net/p", title: "away" }, { id: "yes", component: "Media", url: "https://example.org/p", title: "home" }], dataModel: {} } }] as never);
    render(createElement(A2uiSurface, { processor, surfaceId: "s", catalogs: [utopiaRendererCatalog], onAction: vi.fn() }));
    for (const l of ["away", "home"]) fireEvent.click(await screen.findByText(l));
    expect(open.mock.calls.map((c) => c[0])).toEqual(["https://example.org/p"]);
  });
});
