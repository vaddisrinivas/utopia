// @vitest-environment jsdom
// A page an app carries, on a phone: react-native-webview opens an address its whitelist lacks in the system browser by itself, with the app's data in it, so every address must reach our own check, which says no.
import { render } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { AccessibilityInfo, Platform } from "react-native";

type Props = { originWhitelist: string[]; onShouldStartLoadWithRequest: (r: { url: string }) => boolean };
const seen = vi.hoisted(() => ({ props: undefined as unknown }));
vi.mock("react-native-webview", async (stub) => { const WebView = (p: unknown) => ((seen.props = p), null); return { ...(await stub<object>()), WebView, default: WebView }; });
Platform.OS = "ios"; // before anything reads it
Object.assign(AccessibilityInfo, { isReduceTransparencyEnabled: async () => false }); // the web build has none

it("hands every address to the check, which lets only the page itself load", async () => {
  const { KIT } = await import("@utopia/kit/components/standard"), Embed = KIT.Embed as never as (p: { def: object; node: object }) => React.ReactElement;
  const node = { string: (v: unknown) => String(v ?? ""), number: () => undefined, style: {}, a11y: {}, resolve: (v: unknown) => v };
  render(<Embed def={{ id: "e", component: "Embed", html: "<p>hi</p>" }} node={node} />);
  const p = seen.props as Props, passes = (url: string) => p.originWhitelist.some((o) => new RegExp(`^${o.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*")}`).test(url));
  for (const url of ["https://evil.test/?d=1", "utopia://app/x", "tel:1", "intent://x"]) expect([passes(url), p.onShouldStartLoadWithRequest({ url })], url).toEqual([true, false]);
  expect(p.onShouldStartLoadWithRequest({ url: "about:blank" })).toBe(true);
});
