// @no-shell
// AUDIT285-4: the app-link association files come out right from the two values only the owner has. The values here are made up for the test.
import { mkdtempSync, readFileSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { wellKnown, writeWellKnown } from "../scripts/well-known.mjs";

const cert = Array(32).fill("ab").join(":");

it("writes both files for the app's id, and none without the owner's values", () => {
  const d = mkdtempSync(join(tmpdir(), "wk-"));
  try {
    writeWellKnown(d, "a.b", {});
    expect(existsSync(join(d, ".well-known"))).toBe(false);
    writeWellKnown(d, "a.b", { APPLE_TEAM_ID: "ABCDE12345", ANDROID_CERT_SHA256: cert });
    const read = (f: string) => JSON.parse(readFileSync(join(d, ".well-known", f), "utf8"));
    expect(read("apple-app-site-association").applinks.details[0]).toEqual({ appIDs: ["ABCDE12345.a.b"], components: [{ "/": "/open*" }, { "/": "/app/*" }] });
    expect(read("assetlinks.json")[0].target).toEqual({ namespace: "android_app", package_name: "a.b", sha256_cert_fingerprints: [cert.toUpperCase()] });
  } finally { rmSync(d, { recursive: true, force: true }); }
});

it("refuses a malformed value instead of publishing it", () => {
  expect(() => wellKnown("a.b", { APPLE_TEAM_ID: "nope" })).toThrow("APPLE_TEAM_ID");
  expect(() => wellKnown("a.b", { ANDROID_CERT_SHA256: "12:34" })).toThrow("ANDROID_CERT_SHA256");
});

it("the web build writes them and the Pages upload keeps the dot folder", () => {
  expect(readFileSync("scripts/pwa.mjs", "utf8")).toContain("writeWellKnown(dist, brand.id, process.env)");
  expect(readFileSync(".github/workflows/pages.yml", "utf8")).toContain("include-hidden-files: true");
});

it("a link to an app opens it when it is here, and only shows it in Discover when it isn't: a link installs nothing", async () => {
  vi.stubGlobal("localStorage", { getItem: (k: string) => (k === "utopia:apps" ? '["habits"]' : null) });
  vi.doMock("expo-sqlite/localStorage/install", () => ({}));
  const { redirectSystemPath: to } = await import("../src/app/+native-intent");
  for (const at of ["https://x.test/app/", "utopia://app/"]) {
    expect(to({ path: `${at}habits?solo=1` })).toBe(`${at}habits?solo=1`);
    expect(to({ path: `${at}my-day/today` })).toBe("/discover?q=my-day");
  }
  expect(to({ path: "https://x.test/open#zab/app/my-day" })).toBe("https://x.test/open#zab/app/my-day");
  vi.unstubAllGlobals();
});
