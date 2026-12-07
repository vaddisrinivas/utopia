import { describe, expect, it } from "vitest";
import { testTools } from "./toolHarness";
import { tools } from "../src/utopia/tools/pdf";
import { PDF } from "../src/utopia/tools/pdf-core";
import { pageText } from "../src/utopia/tools/pdf-content";
import { newSecurity } from "../src/utopia/tools/pdf-crypt";
import { decodeJPEG, decodePNG, encodeJPEG, encodePNG } from "../src/utopia/tools/pdf-image";
import { markdownBlocks, typeset } from "../src/utopia/tools/pdf-make";
import { rewrite } from "../src/utopia/tools/pdf-write";

testTools(tools);

describe("pdf internals", () => {
  const doc = () => PDF.load(typeset(markdownBlocks("# Hello\n\nSome **bold** text.\n\n- one\n- two\n")));
  it("typesets markdown and extracts it back", () => {
    const pdf = doc(), t = pageText(pdf, pdf.pages()[0]);
    expect(t).toContain("Hello");
    expect(t).toContain("Some bold text.");
  });
  for (const algo of ["aes-256", "aes-128", "rc4-128"] as const)
    it(`encrypts and decrypts ${algo} with object streams`, () => {
      const enc = rewrite(doc(), { sec: newSecurity("pw", "own", undefined, algo), objstm: true });
      expect(() => PDF.load(enc)).toThrow();
      for (const pw of ["pw", "own"]) { const back = PDF.load(enc, pw); expect(pageText(back, back.pages()[0])).toContain("Hello"); }
    });
  it("round-trips PNG exactly and JPEG closely", () => {
    const r = { w: 20, h: 10, c: 3, data: Uint8Array.from({ length: 600 }, (_, i) => (i * 7) & 255) };
    expect(Array.from(decodePNG(encodePNG(r)).data)).toEqual(Array.from(r.data));
    const flat = { w: 16, h: 16, c: 3, data: new Uint8Array(768).fill(120) }, j = decodeJPEG(encodeJPEG(flat, 90));
    expect(j.w).toBe(16);
    expect(Math.max(...Array.from(j.data, (v) => Math.abs(v - 120)))).toBeLessThan(4);
  });
});
