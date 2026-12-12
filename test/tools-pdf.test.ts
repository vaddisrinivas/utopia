import { describe, expect, it } from "vitest";
import { testTools } from "./toolHarness";
import { tools } from "../packages/tools/pdf";
import { encode as pngEncode } from "fast-png";
import { PDFDocument } from "@cantoo/pdf-lib";
import { decodeJpeg, encodeJpeg } from "../packages/tools/image-jpeg";
import { newSecurity, saveEncrypted } from "../packages/tools/pdf-crypt";
import { asPdf, pageImages, reader, readLines } from "../packages/tools/pdf-kit";
import { markdownBlocks, typeset } from "../packages/tools/pdf-make";
import { sample } from "../packages/tools/pdf-fixtures";
import UTIF from "utif";

testTools(tools);

describe("pdf internals", () => {
  const md = () => typeset(markdownBlocks("# Hello\n\nSome **bold** text.\n\n- one\n- two\n"));
  const pdf = (data: Uint8Array) => ({ name: "t.pdf", mime: "application/pdf", data });
  it("typesets markdown and extracts it back", async () => {
    const t = (await readLines(await md()))[0].map((l) => l.text).join("\n");
    expect(t).toContain("Hello");
    expect(t).toContain("Some bold text.");
  });
  for (const algo of ["aes-256", "aes-128", "rc4-128"] as const)
    it(`encrypts and decrypts ${algo}, and pdf.js opens it too`, async () => {
      const enc = await saveEncrypted(await PDFDocument.load(await md()), newSecurity("pw", "own", undefined, algo));
      await expect(asPdf(pdf(enc))).rejects.toThrow(/password/i);
      for (const pw of ["pw", "own"]) {
        expect((await asPdf(pdf(enc), pw)).texts[0]).toContain("Hello"); // our decryption on pdf-lib
        const page = await (await reader(enc, pw)).getPage(1); // an independent reader
        expect((await page.getTextContent()).items.map((t) => ("str" in t ? t.str : "")).join(" ")).toContain("Hello");
      }
    });
  it("round-trips PNG exactly and JPEG closely through a PDF", async () => {
    const doc = await PDFDocument.create(), px = Uint8Array.from({ length: 600 }, (_, i) => (i * 7) & 255), flat = { w: 16, h: 16, d: new Uint8ClampedArray(1024).fill(120).map((v, i) => (i % 4 === 3 ? 255 : v)) };
    const png = await doc.embedPng(pngEncode({ width: 20, height: 10, data: px, channels: 3 })), jpg = await doc.embedJpg(encodeJpeg(flat, 90));
    doc.addPage([100, 100]).drawImage(png, { x: 0, y: 0, width: 20, height: 10 });
    doc.addPage([100, 100]).drawImage(jpg, { x: 0, y: 0, width: 16, height: 16 });
    const js = await reader(await doc.save()), [p] = [...(await pageImages(js, 0)).values()], [j] = [...(await pageImages(js, 1)).values()];
    expect(Array.from(p.data)).toEqual(Array.from(px));
    expect(j.w).toBe(16);
    expect(Math.max(...Array.from(j.data, (v) => Math.abs(v - 120)))).toBeLessThan(4);
    expect(decodeJpeg(encodeJpeg(flat, 90)).w).toBe(16);
  });
  it("saves CCITT fax images as a TIFF that decodes to the same pixels", async () => {
    const out = await tools.find((t) => t.id === "pdf.images")!.run({ pdf: await sample("fax", ["Fax"], { ccitt: true }) }), tif = (out as { data: Uint8Array }[])[0].data;
    const ifds = UTIF.decode(tif);
    UTIF.decodeImage(tif, ifds[0]);
    const rgba = UTIF.toRGBA8(ifds[0]);
    expect([ifds[0].width, ifds[0].height]).toEqual([8, 8]);
    expect(rgba.every((v) => v === 255)).toBe(true); // all white, as the fax codes say
  });
});
