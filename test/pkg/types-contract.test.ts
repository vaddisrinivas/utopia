// @utopia/types contract: the five shared-type descriptors are data (id, label, fields, accepts) and the registry reads exactly these files.
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { TYPES } from "@utopia/blocks/types";

const DIR = "packages/types";
const FIELD_TYPES = ["text", "longtext", "number", "choice", "bool", "date", "image", "url", "id"];
const files = readdirSync(DIR).filter((f) => f.endsWith(".json") && f !== "package.json").sort();
const read = (f: string) => JSON.parse(readFileSync(`${DIR}/${f}`, "utf8")) as { id: string; label: string; fields: Record<string, string>; accepts?: Record<string, string> };

describe("@utopia/types", () => {
  it("ships the five descriptors", () => expect(files).toEqual(["contact.json", "event.json", "note.json", "place.json", "task.json"]));
  for (const f of files) {
    const t = read(f);
    it(`${f}: id matches the file, fields use known field types`, () => {
      expect(t.id).toBe(f.replace(".json", ""));
      expect(t.label).toMatch(/^[A-Z]/);
      expect(Object.keys(t.fields).length).toBeGreaterThan(0);
      for (const ty of Object.values(t.fields)) expect(FIELD_TYPES).toContain(ty);
    });
    it(`${f}: every accepts role points at a declared field`, () => {
      for (const field of Object.values(t.accepts ?? {})) expect(Object.keys(t.fields)).toContain(field);
    });
    it(`${f}: is the entry the registry serves`, () => expect(TYPES[t.id]).toMatchObject(t));
  }
});
