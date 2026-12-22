import { describe, expect, it } from "vitest";
import { newId, newUuid, shortId } from "@utopia/util/id";

describe("util id", () => {
  it("newId is hex, 2*bytes long, default 16", () => {
    expect(newId()).toMatch(/^[0-9a-f]{16}$/);
    expect(newId(12)).toMatch(/^[0-9a-f]{24}$/);
  });
  it("newUuid is v4 shaped", () => expect(newUuid()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/));
  it("shortId is base36 and at most n long", () => {
    for (const n of [1, 4, 8]) expect(shortId(n)).toMatch(new RegExp(`^[0-9a-z]{1,${n}}$`));
  });
  it("is unique over 1000", () => {
    for (const f of [newId, newUuid]) expect(new Set(Array.from({ length: 1000 }, () => f())).size).toBe(1000);
  });
});
