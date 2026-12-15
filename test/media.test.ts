// Media pipeline (N9): the pure module (thumbnails, OCR, on-device ranking) and the native bridge that exposes
// it to apps as {"native":"thumbnail"|"ocr"|"mediaSearch"}. The web OCR path uses the browser's TextDetector,
// stubbed here; the phone vision path and real thumbnails are on-device checks (no emulator fakes a camera).
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ocrImage, search, searchText, thumbnail, tokens } from "../packages/native/media";
import { gate, type UtopiaMeta } from "../packages/runtime/package";

describe("the on-device media index", () => {
  const items = [
    { id: "a", text: "Grocery receipt: milk, eggs, bread. Total 12.40" },
    { id: "b", text: "Parking receipt downtown, 8.00" },
    { id: "c", text: "Birthday party invitation, Saturday" },
    { id: "d", name: "sunset.jpg", caption: "a red sunset over the bay" },
  ];

  it("cuts text into folded word tokens", () => {
    expect(tokens("Café RÉSUMÉ, 2 items!")).toEqual(["cafe", "resume", "items"]);
    expect(tokens("a I")).toEqual([]); // single letters dropped
    expect(tokens(null)).toEqual([]);
  });

  it("reads an item's text field, else joins its string values", () => {
    expect(searchText({ id: "x", text: "hello" })).toBe("hello");
    expect(searchText({ id: "x", name: "sunset.jpg", caption: "a sunset", n: 3 })).toBe("sunset.jpg  a sunset");
  });

  it("ranks by the query, best first, dropping no-hit items", () => {
    const r = search("receipt", items);
    expect(r.map((x) => x.id)).toEqual(["a", "b"]); // only the two receipts
    expect(r[0].score).toBeGreaterThan(0);
  });

  it("rewards covering more of the query and weighs rarer words more", () => {
    const r = search("grocery milk", items);
    expect(r[0].id).toBe("a"); // the only item with both rare words
  });

  it("matches across joined string values (file name, caption)", () => {
    expect(search("sunset bay", items).map((x) => x.id)).toEqual(["d"]);
  });

  it("returns nothing for an empty query or empty set, and honours the limit", () => {
    expect(search("", items)).toEqual([]);
    expect(search("receipt", [])).toEqual([]);
    expect(search("receipt", items, 1).map((x) => x.id)).toEqual(["a"]);
  });
});

describe("OCR falls back to what the platform offers", () => {
  const realFetch = globalThis.fetch;
  beforeEach(() => {
    delete (globalThis as Record<string, unknown>).TextDetector;
    delete (globalThis as Record<string, unknown>).createImageBitmap;
    globalThis.fetch = realFetch;
  });

  it("says a browser without a text detector can't", async () => {
    expect(await ocrImage("data:image/png;base64,AA")).toBeNull();
  });

  it("joins the lines the browser's detector finds", async () => {
    (globalThis as Record<string, unknown>).createImageBitmap = vi.fn(async () => ({ close: vi.fn() }));
    (globalThis as Record<string, unknown>).TextDetector = class {
      detect = vi.fn(async () => [{ rawValue: "Line one" }, { rawValue: "Line two" }]);
    };
    globalThis.fetch = vi.fn(async () => ({ blob: async () => new Blob(["x"]) })) as unknown as typeof fetch;
    expect(await ocrImage("data:image/png;base64,AA")).toBe("Line one\nLine two");
  });
});

describe("thumbnails need a canvas", () => {
  it("throws where there is no browser canvas (so the native arm keeps the phone's file)", async () => {
    await expect(thumbnail("data:image/png;base64,AA")).rejects.toThrow(/canvas/);
  });
});

describe("the gate lets any app use the media pipeline (no permission)", () => {
  const meta = { permissions: [] } as unknown as UtopiaMeta;
  it("allows thumbnail, ocr and mediaSearch with nothing declared", () => {
    expect(gate(meta, "thumbnail", { uri: "x" })).toBeNull();
    expect(gate(meta, "ocr", { uri: "x" })).toBeNull();
    expect(gate(meta, "mediaSearch", { query: "x", items: [] })).toBeNull();
  });
});
