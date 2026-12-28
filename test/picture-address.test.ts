// A picture's address is read as a browser reads it before it is told whether it stays on this device (ADR 0201): else a space in front sends an app's data to a host it never declared.
import { expect, it } from "vitest";
import { loadable } from "@utopia/core/kit";

it.each([" https://other.test/?q=1", "\n\thttps://other.test/x", "\u0001https://other.test/x", "ht\ntps://other.test/x", "/\\other.test/x", "\\\\other.test/x", "/\t/other.test/x", " //other.test/x", "https:other.test/x", " "])("%j needs a declared host", (url) => {
  expect(loadable(url, [])).toBe(false);
});
it("a declared host, this device's own files and the app's own paths load as before", () => {
  expect(loadable(" https://pics.test/a.png", ["pics.test"])).toBe(true);
  for (const url of ["file:///a.png", "blob:x", "data:image/png;base64,AA", "media:abc", "assets/a.png", "/assets/a b.png", "./a.png"]) expect(loadable(url, []), url).toBe(true);
});
