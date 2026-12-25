// @no-shell
import { describe, expect, it } from "vitest";
import { EMBED_PAGE, embedFiles } from "@utopia/runtime/bridge";
import { hash32 } from "@utopia/util/hash";

// ADR 0107: an Embed frame is the static embed.html + embed.js, not a srcdoc, so the app's page policy never applies to it.
const files = embedFiles();

/** Runs embed.js against a stand-in window: what the frame posts to its parent and over its port, and what it inserts into its own page. */
function frame() {
  const sent: unknown[] = [], heard: unknown[] = [], inserted: string[] = [], handed: unknown[][] = [], parent = { postMessage: (m: unknown, _: string, ports?: unknown[]) => void (handed.push(ports ?? []), heard.push(m)) };
  const port = { onmessage: (_: { data: unknown }) => undefined as void, postMessage: (m: unknown) => void sent.push(m) }, win: Record<string, unknown> & { parent?: typeof parent } = { parent };
  const listeners: ((e: { data: unknown }) => void)[] = [];
  const document = { body: { append: (n: string) => void inserted.push(n) }, createRange: () => ({ createContextualFragment: (h: string) => `fragment:${h}` }) };
  // as in a browser, the page's `parent` is window.parent
  new Function("addEventListener", "dispatchEvent", "MessageEvent", "MessageChannel", "document", "window", `with(window){${files["embed.js"]}}`)(
    (_: string, f: never) => void listeners.push(f), (e: { data: unknown }) => listeners.forEach((f) => f(e)), class { data: unknown; constructor(_: string, o: { data: unknown }) { this.data = o.data; } }, class { port1 = port; port2 = "theirs"; }, document, win);
  return { sent, heard, handed, inserted, win: win as unknown as { parent: { postMessage(m: unknown, to: string): void }; utopia: { get(p: string): Promise<unknown> } }, hear: (data: unknown) => port.onmessage({ data }) };
}

describe("the embed frame document", () => {
  it("has its own policy that allows the page's inline scripts, loads the client as an external same-site script, and carries no inline script", () => {
    const html = files["embed.html"], csp = html.match(/Content-Security-Policy" content="([^"]+)"/)?.[1] ?? "";
    expect(csp).toContain("script-src 'self' 'unsafe-inline' 'unsafe-eval'");
    expect(csp).toContain("default-src 'none'"); // no network
    expect(html).toContain(`<script src="embed.js?v=${EMBED_PAGE.split("=")[1]}"></script>`);
    expect(html).not.toMatch(/<script>/);
  });

  // a browser may still hold the script of the release before (no service worker reaches a sandboxed frame: its own cache does)
  it("has an address that changes with its content, so an old copy is not used beside a newer Utopia", () => {
    const csp = files["embed.html"].match(/Content-Security-Policy" content="([^"]+)"/)![1];
    expect(EMBED_PAGE).toBe(`embed.html?v=${hash32(csp + files["embed.js"]).toString(36)}`);
  });

  it("hands its parent a port, takes the page over it once, and inserts it so its scripts run", () => {
    const f = frame();
    expect(f.heard).toEqual([{ utopiaEmbed: 1 }]);
    expect(f.handed).toEqual([["theirs"]]);
    f.hear({ utopiaEmbed: 1, html: 7 });
    expect(f.inserted).toEqual([]);
    f.hear({ utopiaEmbed: 1, html: "<b>page</b>" });
    f.hear({ utopiaEmbed: 1, html: "<b>again</b>" });
    expect(f.inserted).toEqual(["fragment:<b>page</b>"]);
  });

  it("gives the page window.utopia, and a page's own parent.postMessage, both over the port", async () => {
    const f = frame();
    f.hear({ utopiaEmbed: 1, html: "<b>page</b>" });
    const got = f.win.utopia.get("/greeting"), asked = JSON.parse(f.sent[0] as string);
    expect(asked).toMatchObject({ utopia: 1, op: "get", path: "/greeting" });
    f.win.parent.postMessage("raw", "*");
    expect(f.sent[1]).toBe("raw");
    expect(f.heard).toHaveLength(1); // nothing but the handshake went through the window
    f.hear(JSON.stringify({ utopia: 1, id: asked.id, ok: true, value: "hello" }));
    await expect(got).resolves.toBe("hello");
  });
});
