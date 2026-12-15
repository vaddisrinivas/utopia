// The browser standard APIs behind the web and headset ops (packages/native/browser.ts): each is used when present, and the next best thing when not.
import { afterEach, describe, expect, it, vi } from "vitest";
import { giveFile, showPlaying } from "../packages/native/browser";

const uri = `data:text/plain;base64,${btoa("hi")}`;
const g = globalThis as unknown as Record<string, unknown>;
afterEach(() => { vi.unstubAllGlobals(); delete g.showSaveFilePicker; });

describe("browser APIs", () => {
  it("shares the file itself where the browser can (Web Share, files)", async () => {
    const share = vi.fn(async () => undefined);
    vi.stubGlobal("navigator", { canShare: () => true, share });
    expect(await giveFile(uri, "a.txt", "text/plain")).toBe("shared");
    expect(share).toHaveBeenCalledWith(expect.objectContaining({ files: [expect.objectContaining({ name: "a.txt" })] }));
  });
  it("else saves through the Save dialog (File System Access)", async () => {
    const write = vi.fn(async () => undefined), close = vi.fn(async () => undefined);
    vi.stubGlobal("navigator", {});
    g.showSaveFilePicker = async (o: { suggestedName: string }) => (expect(o.suggestedName).toBe("a.txt"), { createWritable: async () => ({ write, close }) });
    expect(await giveFile(uri, "a.txt")).toBe("saved");
    expect(write).toHaveBeenCalled();
    expect(close).toHaveBeenCalled();
  });
  it("treats a closed share sheet as done, not as an error", async () => {
    vi.stubGlobal("navigator", { canShare: () => true, share: async () => { throw Object.assign(new Error("x"), { name: "AbortError" }); } });
    expect(await giveFile(uri, "a.txt")).toBe("shared");
  });
  it("puts what plays on the media session, and does nothing without one", () => {
    const handlers: Record<string, () => void> = {}, session = { metadata: null as unknown, setActionHandler: (k: string, f: () => void) => void (handlers[k] = f) };
    vi.stubGlobal("MediaMetadata", class { constructor(public o: unknown) {} });
    vi.stubGlobal("navigator", { mediaSession: session });
    const p = { play: vi.fn(), pause: vi.fn() };
    showPlaying("Song", p);
    expect(session.metadata).toMatchObject({ o: { title: "Song" } });
    handlers.pause();
    expect(p.pause).toHaveBeenCalled();
    vi.stubGlobal("navigator", {});
    expect(() => showPlaying("x", p)).not.toThrow();
  });
});
