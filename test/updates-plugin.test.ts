// Signed updates (ADR 0174, plugins/updates.js): off without an address and a certificate; on, signed, with the shell's number and no id.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";

const plugin = createRequire(import.meta.url)("../plugins/updates.js") as (c: object) => any;
const base = { name: "Utopia", slug: "utopia", ios: { bundleIdentifier: "dev.utopia.app" }, android: { package: "dev.utopia.app" } };
const dir = mkdtempSync(join(tmpdir(), "updates-"));
const given = (u: object) => { writeFileSync(join(dir, "u.json"), JSON.stringify(u)); vi.stubEnv("UTOPIA_UPDATES", join(dir, "u.json")); };
afterEach(() => vi.unstubAllEnvs());
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("the updates plugin", () => {
  it("this repo's build asks its own domain for updates, signed", () => {
    const c = plugin({ ...base });
    expect(c.updates).toMatchObject({ enabled: true, url: "https://apps.thetechcruise.com/updates", codeSigningCertificate: "updates-root.crt" });
  });
  it("stays off without a certificate: nothing unsigned is ever asked for", () => {
    given({ url: "http://127.0.0.1:8080" });
    expect(plugin({ ...base }).updates).toEqual({ enabled: false });
  });
  it("on: signed, asked at start, used at the next one, with the shell's number and no id", () => {
    given({ url: "http://127.0.0.1:8080/", certificate: "root.pem" });
    const c = plugin({ ...base });
    expect(c.updates).toMatchObject({ enabled: true, checkAutomatically: "ON_LOAD", fallbackToCacheTimeout: 0, enableBsdiffPatchSupport: true, codeSigningIncludeManifestResponseCertificateChain: true, codeSigningMetadata: { keyid: "main", alg: "rsa-v1_5-sha256" }, requestHeaders: { "EAS-Client-ID": "", "Expo-Fatal-Error": "" } });
    expect(c.updates.codeSigningCertificate).toMatch(/root\.pem$/);
    expect([c.ios.runtimeVersion, c.android.runtimeVersion]).toEqual(["ios-1", "android-1"]);
  });
});
