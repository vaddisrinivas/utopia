// @vitest-environment jsdom
// Choosing a text size shows it at once: a restart was a blank screen for seconds on a phone, and what was open went with it.
import { act, cleanup, render, screen } from "@testing-library/react";
import { useSyncExternalStore } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const reload = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock("expo", async () => ({ ...(await vi.importActual<object>("expo-modules-core")), isRunningInExpoGo: () => false, requireOptionalNativeModule: () => null, reloadAppAsync: reload, requireNativeView: () => () => null }));
vi.mock("expo-router", () => ({ router: { push: vi.fn() } }));

const { command } = await import("../src/shell/commands");
const { onLang, langVersion } = await import("../src/shell/strings");
const { theme } = await import("@utopia/theme/theme");
const { MessageProcessor } = await import("@utopia/a2ui");
const { A2uiSurface } = await import("@utopia/core/Surface");
const { utopiaRendererCatalog } = await import("@utopia/kit/catalog/utopiaCatalog");
const { CATALOG_ID, utopiaCatalogSpec } = await import("@utopia/runtime/package");

beforeEach(() => reload.mockClear());
afterEach(async () => { cleanup(); await command("set_text_size", { value: "default" }); });
const px = (text: string) => parseFloat(getComputedStyle(screen.getByText(text)).fontSize);

it("every kind of text takes the new size without a restart", async () => {
  const processor = new MessageProcessor({ catalogs: [utopiaCatalogSpec] });
  processor.process([{ version: "1.0", createSurface: { surfaceId: "s", catalogId: CATALOG_ID, dataModel: {}, components: [
    { id: "root", component: "Column", children: ["h", "p", "c"] },
    { id: "h", component: "Text", variant: "h2", text: "Heading" }, { id: "p", component: "Text", text: "Reading" }, { id: "c", component: "Text", variant: "caption", text: "Note" },
  ] } }]);
  const Root = () => <A2uiSurface key={useSyncExternalStore(onLang, langVersion)} processor={processor} surfaceId="s" catalogs={[utopiaRendererCatalog]} />; // as the root layout does
  render(<Root />);
  await screen.findByText("Heading");
  const was = ["Heading", "Reading", "Note"].map(px);
  await act(async () => void (await command("set_text_size", { value: "largest" })));
  await screen.findByText("Heading");
  const now = ["Heading", "Reading", "Note"].map(px);
  now.forEach((n, i) => expect(n / was[i]).toBeCloseTo(1.5, 0.5));
  expect(now[1]).toBe(theme.font.body);
  expect(localStorage.getItem("utopia:textScale")).toBe("largest");
  expect(reload).not.toHaveBeenCalled();
});
it("a choice that changes more than text still restarts", async () => {
  await command("set_density", { value: "compact" });
  await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
  localStorage.removeItem("utopia:density");
});
