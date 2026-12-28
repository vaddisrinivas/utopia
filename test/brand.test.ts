// @no-shell
// brand.json (docs/guide/fork.md): the shipped file is valid, the checks catch a wrong fork, and links use the brand's scheme.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
// @ts-expect-error tsx-only script path
import { appIds, missingApps } from "../scripts/bundle-apps.mts";
import { BRAND, brandErrors, link, repoUrl, type Brand } from "@utopia/util/brand";

const ok: Brand = {
  name: "Kitchen Pal", slug: "kitchen-pal", id: "io.github.someone.kitchenpal", macId: "io.github.someone.kitchenpal.mac", scheme: "kitchenpal",
  domain: "", repo: "someone/kitchen-pal", sources: [], google: { web: "", ios: "", android: "" }, pushProjectId: "",
};

describe("brand.json", () => {
  it("the shipped one is valid", () => {
    expect(brandErrors(JSON.parse(readFileSync("brand.json", "utf8")))).toEqual([]);
  });
  it("the tools have a second address that needs no domain: GitHub's own for this repo (ADR 0203)", () => {
    const b = JSON.parse(readFileSync("brand.json", "utf8")), [owner, repo] = b.repo.split("/");
    expect(b.mirrors).toEqual([`https://${owner}.github.io/${repo}`]);
  });
  it("a fork's own is valid, with or without what it ships with", () => {
    expect(brandErrors(ok)).toEqual([]);
    expect(brandErrors({ ...ok, bundle: { solo: "audio-loop", hide: ["create", "chat"], ai: { url: "http://ollama.local:11434/v1", model: "llama3.1" }, relay: "https://sync.example.com" } })).toEqual([]);
    expect(brandErrors({ ...ok, bundle: { starters: ["notes", "food"], lock: "focus-break-timer" } })).toEqual([]);
  });
  it("says what's wrong", () => {
    const e = (b: Partial<Brand>) => brandErrors({ ...ok, ...b }).join(" | ");
    expect(e({ id: "kitchenpal" })).toMatch(/^id:/);
    expect(e({ macId: ok.id })).toMatch(/macId: must differ/);
    expect(e({ scheme: "https" })).toMatch(/^scheme:/);
    expect(e({ scheme: "Kitchen Pal" })).toMatch(/^scheme:/);
    expect(e({ domain: "https://example.com" })).toMatch(/^domain:/);
    expect(e({ repo: "kitchen-pal" })).toMatch(/^repo:/);
    expect(e({ sources: ["http://plain.example/index.json"] })).toMatch(/^sources:/);
    expect(e({ bundle: { solo: "a", lock: "b" } })).toMatch(/solo or lock/);
    expect(e({ bundle: { hide: ["settings" as never] } })).toMatch(/bundle\.hide/);
    expect(e({ bundle: { ai: { url: "ollama.local" } } })).toMatch(/bundle\.ai/);
    expect(e({ bundle: { starters: ["Not An Id"] } })).toMatch(/bundle\.starters/);
  });
});

describe("links", () => {
  it("use the brand's scheme and repo", () => {
    expect(link("run/notes/add")).toBe(`${BRAND.scheme}://run/notes/add`);
    expect(link()).toBe(`${BRAND.scheme}://`);
    expect(repoUrl("#readme")).toBe(`https://github.com/${BRAND.repo}#readme`);
  });
});

describe("bundle apps", () => {
  const have = new Set(["notes", "food"]);
  it("every app the bundle names must exist in apps/", () => {
    expect(missingApps(undefined, have)).toEqual([]);
    expect(missingApps({ starters: ["notes", "food"], solo: "notes" }, have)).toEqual([]);
    expect(missingApps({ starters: ["notes", "nope"], lock: "gone" }, have)).toEqual(['bundle: no app "nope" in apps/', 'bundle: no app "gone" in apps/']);
  });
  it("reads app ids from the apps folder, and the shipped brand names only real ones", () => {
    expect(appIds().size).toBeGreaterThan(0);
    expect(missingApps(JSON.parse(readFileSync("brand.json", "utf8")).bundle, appIds())).toEqual([]);
  });
});
