// @no-shell
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
// @ts-expect-error tsx-only script path
import { applyDrafts, fill, missing, run, serialize, translateAll } from "../scripts/gen-words.mts";

const dirs: string[] = [];
const tmp = () => { const d = mkdtempSync(join(tmpdir(), "gen-test-")); dirs.push(d); return d; };
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });

describe("gen:words", () => {
  const en = ["One", "Two", "Three"];
  it("adds only missing words, English copy, keeping existing order and values", () => {
    const lang = { Two: "Zwei", Extra: "Zusatz" };
    expect(missing(en, lang)).toEqual(["One", "Three"]);
    const { next, added } = fill(en, lang);
    expect(Object.entries(next)).toEqual([["Two", "Zwei"], ["Extra", "Zusatz"], ["One", "One"], ["Three", "Three"]]);
    expect(added).toEqual(["One", "Three"]);
    expect(fill(en, next).added).toEqual([]);
  });
  it("applies drafts only over the English copy and only with the same placeholders", () => {
    const lang = { Hi: "Hi", "Save {n}": "Save {n}", Done: "Fertig", Same: "Same" };
    const { next, applied } = applyDrafts(lang, { Hi: "Hallo", "Save {n}": "Speichern", Done: "Erledigt", Same: "Same" });
    expect(applied).toEqual(["Hi"]);
    expect(next).toEqual({ ...lang, Hi: "Hallo" });
  });
  const setup = () => {
    const d = tmp();
    writeFileSync(join(d, "en.json"), JSON.stringify(en)); writeFileSync(join(d, "more.json"), '["Only more"]');
    writeFileSync(join(d, "de.json"), serialize({ One: "Eins" })); writeFileSync(join(d, "fr.json"), serialize({ One: "Un", Two: "Deux", Three: "Trois" }));
    return d;
  };
  it("--check changes nothing; a run fills every lang file, leaves complete ones alone and lists untranslated words in the sidecar", async () => {
    const d = setup(), side = join(tmp(), "side.json"), before = readFileSync(join(d, "fr.json"), "utf8");
    expect((await run(d, side, { check: true })).added).toEqual({ de: 2, fr: 0 });
    expect(JSON.parse(readFileSync(join(d, "de.json"), "utf8"))).toEqual({ One: "Eins" });
    const r = await run(d, side);
    expect(r.untranslated).toEqual({ de: ["Two", "Three"] });
    expect(JSON.parse(readFileSync(join(d, "de.json"), "utf8"))).toEqual({ One: "Eins", Two: "Two", Three: "Three" });
    expect(readFileSync(join(d, "fr.json"), "utf8")).toBe(before);
    expect(JSON.parse(readFileSync(side, "utf8"))).toEqual({ de: ["Two", "Three"] });
    expect((await run(d, side)).untranslated).toEqual({ de: ["Two", "Three"] }); // idempotent
  });
  it("--translate: one batched call, answers used, bad answers stay English", async () => {
    const d = setup(); let calls = 0;
    const ai = { name: "fake", reply: async () => { calls++; return `here: {"de": {"Two": "Zwei", "Three": ""}}`; } };
    const r = await run(d, join(tmp(), "side.json"), { ai: ai as never });
    expect(calls).toBe(1);
    expect(JSON.parse(readFileSync(join(d, "de.json"), "utf8"))).toEqual({ One: "Eins", Two: "Zwei", Three: "Three" });
    expect(r.untranslated).toEqual({ de: ["Three"] });
    expect(await translateAll(ai as never, { de: [] })).toEqual({});
    expect(calls).toBe(1);
  });
});
