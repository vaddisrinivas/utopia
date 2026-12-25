// A release stops while brand.json holds test keys (ADR 0174): a phone or Mac built with them takes no update the owner signs.
import { X509Certificate } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/** The test values this repo carried before the owner's keys: public halves, never to ship again. */
const THROWAWAY = ["c366153bb65775e2c58343287fc4663598f0c86236e036369a8af911e63f2ad3", "e1053e1ac2118b0a9ac095d7fb987d1105eb9e323f802513ba374b6008323fb1", "9B:5B:19:60:80:D5:30:00:53:8C:72:96:93:EA:6E:7F:79:1E:44:65:57:1B:81:F5:82:BA:29:C1:53:F1:77:94"];

describe("the keys a release is built with", () => {
  const text = readFileSync("brand.json", "utf8"), brand = JSON.parse(text) as { updates?: { certificate: string }; siteKeys?: string[] };
  it("are not test values: a root certificate, and the web key with a different spare", () => {
    const pem = readFileSync(brand.updates!.certificate, "utf8"), root = new X509Certificate(pem);
    expect(text).not.toMatch(/throwaway/i);
    expect(pem).not.toMatch(/PRIVATE KEY/);
    expect(root.ca).toBe(true);
    expect(brand.siteKeys).toHaveLength(2);
    expect(new Set(brand.siteKeys).size).toBe(2);
    for (const k of brand.siteKeys!) expect(k).toMatch(/^[0-9a-f]{64}$/);
    for (const v of [...brand.siteKeys!, root.fingerprint256]) expect(THROWAWAY).not.toContain(v);
  });
});
