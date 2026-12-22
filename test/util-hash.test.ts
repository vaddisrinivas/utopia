import { describe, expect, it } from "vitest";
import { djb2add, djb2xor, fnvHex4, hash32, sha256hex, shaHex, x31 } from "@utopia/util/hash";

const IN = ["", "a", "hello world", "Ünï😀cødé", '{"a":[1,2,3]}', "x".repeat(300)];
// Vectors captured from the pre-move copies (watchSync, jobs, model/widgetPics, notionApi).
const G = {
  djb2xor: ["45h", "3t1g", "1x0xvt1", "p80t1v", "1hvicr2", "11i8dmt"],
  djb2add: ["45h", "3t3a", "eslcxt", "120k5xf", "1aeotuq", "1b8e4o5"],
  x31: ["0", "2p", "to5x38", "zf3kai", "udn6qd", "15ykwzk"],
  x31seed7: ["7", "8q", "18m4r4t", "139nkox", "16vs3zi", "18czgqv"],
  fnvHex4: ["17ed628ff0e81560d5fdf5447b128cbd", "98b2bcaaef0ec5807c12b65f79a14a21", "bdb0210d897efacad568c74e9dd6e755", "2703cb615c7cc28c42bdc37a127e0ded", "3b980890db75243492ece5c122b0baa5", "a20c057fc494c770ba617914c4b9773d"],
};
describe("util/hash legacy algorithms (golden)", () => {
  it("djb2xor", () => expect(IN.map(djb2xor)).toEqual(G.djb2xor));
  it("djb2add", () => expect(IN.map(djb2add)).toEqual(G.djb2add));
  it("x31 seed 0 and 7", () => { expect(IN.map((s) => x31(s))).toEqual(G.x31); expect(IN.map((s) => x31(s, 7))).toEqual(G.x31seed7); });
  it("fnvHex4", () => expect(IN.map(fnvHex4)).toEqual(G.fnvHex4));
});
describe("shaHex", () => {
  it("matches sha256hex for strings, slices, takes bytes", () => {
    expect(shaHex("abc")).toBe(sha256hex("abc"));
    expect(shaHex("abc", 8)).toBe("ba7816bf");
    expect(shaHex(new TextEncoder().encode("abc"), 8)).toBe("ba7816bf");
    expect(shaHex("", 0)).toBe("");
    expect(shaHex(new Uint8Array(0))).toBe("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
  });
  it("hash32 is FNV-1a", () => expect(hash32("")).toBe(2166136261));
});
