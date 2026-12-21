// @vitest-environment jsdom
// /requests is a short alias of /settings/requests (LAYOUT4); other unknown paths keep the not-found page.
import { expect, it, vi } from "vitest";

vi.doMock("expo-router", () => ({ Redirect: () => null, usePathname: () => "/requests" }));
vi.doMock("../src/shell/sys", () => ({ SysScreen: () => null }));

it("maps /requests to the settings section and nothing else", async () => {
  const { ALIAS } = await import("../src/app/+not-found");
  expect(ALIAS).toEqual({ "/requests": "/settings/requests" });
});
