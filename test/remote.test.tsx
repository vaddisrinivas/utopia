// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createElement } from "react";
import { Linking } from "react-native";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AppView } from "@utopia/core/AppView";
import { CATALOG_ID } from "@utopia/runtime/package";
import { checkV1 as check, parseV1 as parsePackage } from "./support/v1";
import { AppRuntime } from "@utopia/runtime/runtime";

// Every UI library aliases to test/stubs/ui.tsx, so one mock covers them: images become <img src>, video/WebView tagged
// boxes, and markdown exposes its image rule and link handler.
vi.mock("expo-image", async (orig) => { const o = await orig<{ default: { glyphMap: object } }>(); return {
  ...o,
  Image: (p: { source: { uri: string } }) => createElement("img", { src: p.source.uri }),
  useVideoPlayer: () => ({}),
  VideoView: () => createElement("i", { "data-testid": "video" }),
  WebView: (p: { source: { uri: string } }) => createElement("i", { "data-testid": "webview", "data-uri": p.source.uri }),
  default: Object.assign((p: { children: string; rules: { image: (n: unknown) => unknown }; onLinkPress: (u: string) => boolean }) => {
    if (typeof p.children !== "string") return createElement(o.default as never, p as never); // not markdown: the same stub is the icon font too
    const out: unknown[] = [];
    for (const m of p.children.matchAll(/!\[([^\]]*)\]\(([^)]+)\)|\[([^\]]+)\]\(([^)]+)\)/g))
      out.push(m[2] ? p.rules.image({ key: m[2], attributes: { src: m[2], alt: m[1] } }) : createElement("button", { key: m[4], onClick: () => p.onLinkPress(m[4]) }, m[3]));
    return createElement("div", null, ...(out as never[]));
  }, { glyphMap: o.default.glyphMap }), // the same stub is the icon font: glyph() reads its glyphMap
}; });

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const app = (hosts: string[], components: unknown[], rows: unknown[] = []) =>
  parsePackage({
    name: "T", description: "t", utopia: { v: 1, id: "t", permissions: ["web"], hosts },
    messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: CATALOG_ID, dataModel: { rows }, components: [{ id: "root", component: "Column", children: components.map((_, i) => `c${i}`) }, ...components.map((c, i) => ({ id: `c${i}`, ...(c as object) }))] } }],
  });
const show = (hosts: string[], components: unknown[], rows?: unknown[]) => {
  const pkg = app(hosts, components, rows);
  expect(check(pkg)).toEqual([]);
  return render(<AppView runtime={new AppRuntime(pkg, undefined, { save: () => undefined, native: async () => undefined })} />);
};
const srcs = () => [...document.querySelectorAll("img")].map((i) => i.getAttribute("src"));

const OK = "https://cdn.example.org/a.png", NO = "https://evil.example.net/a.png";

describe("remote content obeys the app's hosts", () => {
  it("Image", () => {
    show(["example.org"], [{ component: "Image", url: OK }, { component: "Image", url: NO }, { component: "Image", url: "file:///x.jpg" }, { component: "Image", url: "//evil.example.net/a.png" }, { component: "Image", url: "http://cdn.example.org/a.png" }]);
    expect(srcs()).toEqual([OK, "file:///x.jpg"]);
  });
  it("Media image, video, audio and YouTube", () => {
    show(["example.org"], [{ component: "Media", url: OK }, { component: "Media", url: NO }, { component: "Media", url: "https://cdn.example.org/v.mp4" }, { component: "Media", url: "https://evil.example.net/v.mp4" }, { component: "Media", url: "blob:abc/v.mp3" }]);
    expect(srcs()).toEqual([OK]);
    expect(screen.getAllByTestId("video").length).toBe(2); // allowed video + local blob audio
    expect(screen.getAllByText(/blocked: not in this app's hosts/).length).toBe(2);
    cleanup();
    show([], [{ component: "Media", url: "https://youtu.be/dQw4w9WgXcQ" }]);
    expect(document.querySelector("iframe")).toBeNull();
    cleanup();
    show(["youtube-nocookie.com"], [{ component: "Video", url: "https://youtu.be/dQw4w9WgXcQ" }]);
    expect(document.querySelector("iframe")).toBeNull(); // nothing is contacted until the person presses play
    fireEvent.click(screen.getByRole("button", { name: /youtube-nocookie\.com/ }));
    expect(document.querySelector("iframe")?.getAttribute("src")).toContain("youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=1");
  });
  it("Video", () => {
    show(["example.org"], [{ component: "Video", url: "https://cdn.example.org/v.mp4" }, { component: "Video", url: "https://evil.example.net/v.mp4" }]);
    expect(screen.getAllByTestId("video").length).toBe(1);
  });
  it("Embed: declared hosts only, never Utopia's own origin", () => {
    vi.stubGlobal("location", { origin: "https://app.example.org" }); // allow-same-origin + allow-scripts would let a same-origin page lift its sandbox
    show(["example.org"], [{ component: "Embed", url: "https://cdn.example.org/p" }, { component: "Embed", url: NO }, { component: "Embed", url: "https://app.example.org/x" }]);
    expect(screen.getAllByText(/Embed blocked/).length).toBe(2);
    expect(document.querySelectorAll("iframe").length).toBe(0);
    fireEvent.click(screen.getByRole("button", { name: /cdn\.example\.org/ }));
    expect(document.querySelectorAll("iframe").length).toBe(1);
  });
  it("Embed asset: a page the shell carries loads on demand into the offline sandbox; an unknown name says so", async () => {
    show([], [{ component: "Embed", asset: "blocks" }, { component: "Embed", asset: "constructor" }]);
    expect(screen.getByText(/No page called constructor/)).toBeTruthy();
    const frame = await vi.waitFor(() => { const f = document.querySelector("iframe"); if (!f) throw new Error("not loaded yet"); return f; });
    expect(frame.getAttribute("sandbox")).toBe("allow-scripts");
    // EMBED1 (ADR 0107): the frame loads the static embed.html (its CSP is asserted in test/embed-frame.test.ts); no srcdoc, so no inherited page CSP
    expect(frame.getAttribute("srcdoc")).toBeNull();
    expect(frame.getAttribute("src")).toMatch(/embed\.html/);
  });
  it("Map tiles", () => {
    show([], [{ component: "Map", lat: 1, lng: 1 }]);
    expect(srcs()).toEqual([]);
    cleanup();
    show(["openstreetmap.org"], [{ component: "Map", lat: 1, lng: 1 }]);
    expect(srcs().length).toBe(9);
  });
  it("Carousel", () => {
    show(["example.org"], [{ component: "Carousel", data: { "@path": "/rows" } }], [{ id: "a", name: "A", image: OK }, { id: "b", name: "B", image: NO }, { id: "c", name: "C", image: "data:image/png;base64,AAAA" }]);
    expect(srcs()).toEqual([OK, "data:image/png;base64,AAAA"]);
  });
  it("Avatar", () => {
    show(["example.org"], [{ component: "Avatar", name: "Ada Lovelace", url: OK }, { component: "Avatar", name: "Bob Ross", url: NO }]);
    expect(srcs()).toEqual([OK]);
    expect(screen.getByText("BR")).toBeTruthy(); // blocked: initials instead
  });
  it("Markdown images", async () => {
    show(["example.org"], [{ component: "Markdown", text: `![a](${OK}) ![b](${NO}) ![c](media://x/y.png)` }]);
    await waitFor(() => expect(srcs()).toEqual([OK, "media://x/y.png"])); // the markdown view loads on first use (PERF-A)
  });
  it("Markdown links open only web, mail and phone links, like openUrl", async () => {
    const open = vi.spyOn(Linking, "openURL").mockResolvedValue(undefined as never);
    show([], [{ component: "Markdown", text: "[web](https://anywhere.example.net/) [mail](mailto:a@b.co) [bad](javascript:alert(1)) [file](file:///etc/passwd)" }]);
    for (const l of ["web", "mail", "bad", "file"]) fireEvent.click(await screen.findByText(l));
    expect(open.mock.calls.map((c) => c[0])).toEqual(["https://anywhere.example.net/", "mailto:a@b.co"]);
  });
});
